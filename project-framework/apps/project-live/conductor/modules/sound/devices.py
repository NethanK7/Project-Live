"""Audio sources. Both push mono float32 chunks into a queue.

MicSource  - microphone or audio interface (sounddevice). On an interface
             with many inputs, pick one channel (e.g. the lead vocal from
             the desk) or the mix of all of them.
FileSource - an audio file played in real time, so the whole app can be
             demoed and tested without a band or a microphone
"""
import os
import queue
import threading
import time

import numpy as np

SR = 22050       # every block the app handles is mono float32 at this rate
HOP = 2048       # samples per block (~93 ms)


def list_inputs(refresh=False):
    """Input devices. refresh=True re-scans (finds interfaces plugged in after start)."""
    try:
        import sounddevice as sd
        if refresh:
            sd._terminate()
            sd._initialize()
        default = sd.default.device[0]
        return [{"id": i, "name": d["name"], "default": i == default, "channels": int(d["max_input_channels"])}
                for i, d in enumerate(sd.query_devices()) if d["max_input_channels"] > 0]
    except Exception:
        return []


class MicSource:
    """channel: None = mix of all inputs, 0.. = that input only."""
    kind = "mic"

    def __init__(self, q, device=None, channel=None, name=None):
        self.q, self.device, self.channel, self.name = q, device, channel, name
        self.sr, self.stream, self.last = SR, None, time.monotonic()

    def _cb(self, indata, frames, t, status):
        # Runs on the audio thread: copy and get out, nothing else.
        self.last = time.monotonic()
        x = indata[:, self.channel] if self.channel is not None else indata.mean(axis=1)
        try:
            self.q.put_nowait(np.ascontiguousarray(x, dtype=np.float32))
        except queue.Full:
            pass

    def start(self, rescan=False):
        import sounddevice as sd
        if rescan:
            list_inputs(refresh=True)
        if self.name:                          # device numbers change when things are plugged in
            for i, d in enumerate(sd.query_devices()):
                if d["name"] == self.name and d["max_input_channels"] > 0:
                    self.device = i
                    break
        info = sd.query_devices(self.device, "input")
        if self.channel is not None and self.channel >= info["max_input_channels"]:
            raise ValueError(f"{info['name']} has no input {self.channel + 1}")
        self.channels = self.channel + 1 if self.channel is not None else min(2, int(info["max_input_channels"]))
        try:
            self._open(sd, SR)
        except Exception:
            # Device refuses 22.05 kHz: use its own rate, AudioInput resamples.
            self._open(sd, int(info["default_samplerate"]))
        self.last = time.monotonic()

    def _open(self, sd, sr):
        self.sr = sr
        self.stream = sd.InputStream(samplerate=sr, channels=self.channels, dtype="float32",
                                     device=self.device, callback=self._cb)
        self.stream.start()

    def alive(self):
        """False when the device stopped delivering audio (unplugged, driver reset)."""
        return self.stream is not None and self.stream.active and time.monotonic() - self.last < 2.5

    def stop(self):
        s, self.stream = self.stream, None
        if s:
            try:
                s.stop()
                s.close()
            except Exception:
                pass


class FileSource:
    kind = "file"
    sr = SR

    def __init__(self, q, path, speed=1.0, play=True):
        self.q, self.path, self.speed = q, path, speed
        self.play = play and not os.environ.get("PL_MUTE")   # PL_MUTE=1: do not play files out loud
        self._stop = threading.Event()

    def start(self, rescan=False):
        import librosa
        native, sr = librosa.load(self.path, sr=None, mono=True)
        self.y = librosa.resample(native, orig_sr=sr, target_sr=SR) if sr != SR else native
        if self.play:
            try:
                import sounddevice as sd
                sd.play(native, sr)
            except Exception:
                self.play = False
        threading.Thread(target=self._run, daemon=True).start()

    def alive(self):
        return True

    def _run(self):
        t0 = time.monotonic()
        for i in range(0, len(self.y) - HOP + 1, HOP):
            if self._stop.is_set():
                return
            if self.speed:
                delay = t0 + (i + HOP) / SR / self.speed - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
            self.q.put(self.y[i:i + HOP].astype(np.float32))
        self.q.put(None)                       # end of file

    def stop(self):
        self._stop.set()
        if self.play:
            try:
                import sounddevice as sd
                sd.stop()
            except Exception:
                pass
