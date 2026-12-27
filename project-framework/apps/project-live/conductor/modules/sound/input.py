"""AudioInput: the selected microphone or interface, kept open.

One thread reads it in blocks of HOP samples at SR (resampled if the device runs at another rate) and, for
every block, emits show events "level" (rms) and "audio" (the block: the lights hear the band) and publishes
the meter as {"type": "live", "mode": "monitor", "input", "level_db", "clip"}. An interface that stops
delivering (unplugged, driver reset) is reported and reopened every 2 s until it is back.
"""
import queue
import threading
import time
from fractions import Fraction

import numpy as np

from .devices import HOP, SR, MicSource

FPS = SR / HOP                # ~10.8 blocks a second
CLIP_AT = 0.98                # a sample this close to full scale counts as clipped
CLIP_WARN = 5                 # clipped blocks within a few seconds before warning the operator
RETRY_SEC = 2.0


class AudioInput:
    def __init__(self, show):
        self.show = show
        self.thread = self.source = None
        self._halt = threading.Event()
        self._ctl = threading.RLock()          # one start/stop at a time

    def start(self, device=None, channel=None, name=None):
        with self._ctl:
            self._stop()
            self.q = queue.Queue(maxsize=4000)
            src = MicSource(self.q, device, channel, name)
            src.start()
            self.source, self.key = src, f"mic:{device}"
            self.n, self.level, self.lost_since = 0, 0.0, None
            self.clip_at, self.clip_hits, self.clip_warned = -10**6, 0, -10**6
            self._halt = threading.Event()
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()

    def stop(self):
        with self._ctl:
            self._stop()

    def _stop(self):
        t = self.thread
        if t is None or not t.is_alive():
            return
        self._halt.set()
        if t is not threading.current_thread():
            t.join(timeout=5)

    # ---- worker thread ----
    def _run(self):
        buf = np.zeros(0, dtype=np.float32)
        try:
            while not self._halt.is_set():
                try:
                    chunk = self.q.get(timeout=0.2)
                except queue.Empty:
                    self._check_input()
                    continue
                if chunk is None:
                    break
                ratio = Fraction(SR, self.source.sr)        # per chunk: a reconnect may open at another rate
                if ratio != 1:
                    from scipy.signal import resample_poly
                    chunk = resample_poly(chunk, ratio.numerator, ratio.denominator).astype(np.float32)
                buf = np.concatenate([buf, chunk])
                while len(buf) >= HOP:
                    self._on_block(buf[:HOP])
                    buf = buf[HOP:]
        finally:
            self.source.stop()
            self.show.publish({"type": "live", "mode": "idle"})

    def _on_block(self, block):
        self.n += 1
        rms = float(np.sqrt(np.mean(block ** 2)))
        self.level = max(rms, self.level * 0.85)
        self.show.events.emit("level", rms)
        self.show.events.emit("audio", block)
        self._check_clip(block)
        if self.n % 2 == 0:
            self.show.publish({"type": "live", "mode": "monitor", "input": self.key,
                               "level_db": round(20 * np.log10(self.level + 1e-6), 1),
                               "clip": self.n - self.clip_at < 2 * FPS})

    def _check_clip(self, block):
        if float(np.abs(block).max()) < CLIP_AT:
            return
        self.clip_hits = self.clip_hits + 1 if self.n - self.clip_at < 3 * FPS else 1
        self.clip_at = self.n
        if self.clip_hits >= CLIP_WARN and self.n - self.clip_warned > 30 * FPS:
            self.clip_warned = self.n
            self.show.say("Input is clipping: lower the gain on the desk or interface", "warn")
            self.show.changed()

    def _check_input(self):
        """The interface was unplugged or stopped: say so, and keep trying to get it back."""
        if self.source.alive():
            if self.lost_since is not None:
                self.lost_since = None
                self.show.say("Audio input is back")
                self.show.changed()
            return
        now = time.monotonic()
        if self.lost_since is None:
            self.lost_since, self.next_retry = now, now
            self.show.say("Audio input lost: reconnecting…", "warn")
            self.show.changed()
        if now >= self.next_retry:
            self.next_retry = now + RETRY_SEC
            self.source.stop()
            try:
                self.source.start(rescan=True)
            except Exception:
                pass
