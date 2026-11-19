"""Audio sources. Both push mono float32 chunks into a queue.

MicSource  - microphone / audio interface (sounddevice)
FileSource - an audio file played in real time, so the whole app can be
             demoed and tested without a band or a microphone
"""
import os
import queue
import threading
import time

import numpy as np

from engine.features import SR, HOP


def list_inputs():
    try:
        import sounddevice as sd
        default = sd.default.device[0]
        return [{"id": i, "name": d["name"], "default": i == default}
                for i, d in enumerate(sd.query_devices()) if d["max_input_channels"] > 0]
    except Exception:
        return []


class MicSource:
    kind = "mic"

    def __init__(self, q, device=None):
        self.q, self.device, self.sr, self.stream = q, device, SR, None

    def _cb(self, indata, frames, t, status):
        # Runs on the audio thread: copy and get out, nothing else.
        try:
            self.q.put_nowait(indata[:, 0].copy())
        except queue.Full:
            pass

    def start(self):
        import sounddevice as sd
        try:
            self._open(sd, SR)
        except Exception:
            # Device refuses 22.05 kHz: use its own rate, the listener resamples.
            self._open(sd, int(sd.query_devices(self.device, "input")["default_samplerate"]))

    def _open(self, sd, sr):
        self.sr = sr
        self.stream = sd.InputStream(samplerate=sr, channels=1, dtype="float32",
                                     device=self.device, callback=self._cb)
        self.stream.start()

    def stop(self):
        if self.stream:
            self.stream.stop()
            self.stream.close()
            self.stream = None


class FileSource:
    kind = "file"
    sr = SR

    def __init__(self, q, path, speed=1.0, play=True):
        self.q, self.path, self.speed = q, path, speed
        self.play = play and not os.environ.get("PL_MUTE")   # PL_MUTE=1: do not play files out loud
        self._stop = threading.Event()

    def start(self):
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
