"""Streaming (causal) chroma for the live path.

CENS in features.py looks at audio on both sides of each frame, which is
fine for identifying a finished clip but impossible live. This class only
ever uses past audio: one hop of samples in, one 12-note frame out.

The reference songs are pushed through the same class offline, so the
live frames and the reference frames are directly comparable.
"""
import numpy as np
import librosa

from .features import SR, HOP

N_FFT = 4096


class StreamingChroma:
    def __init__(self, sr=SR, hop=HOP, n_fft=N_FFT, alpha=0.5):
        self.hop = hop
        self.fb = librosa.filters.chroma(sr=sr, n_fft=n_fft)   # (12, bins)
        self.win = np.hanning(n_fft)
        self.buf = np.zeros(n_fft)
        self.alpha = alpha            # EMA weight of the newest frame
        self.ema = np.zeros(12)

    def push(self, block):
        """Feed exactly `hop` samples, get one unit-length chroma frame (12,)."""
        self.buf = np.concatenate([self.buf[len(block):], block])
        power = np.abs(np.fft.rfft(self.buf * self.win)) ** 2
        c = self.fb @ power
        total = c.sum()
        if total < 1e-10:                        # silence
            return np.zeros(12)
        c = np.log1p(50.0 * c / total)           # level-independent log compression
        c = c - c.min()                          # remove the flat noise floor
        self.ema = self.alpha * c + (1 - self.alpha) * self.ema   # past frames only
        # Centre before normalising: the dot product of two frames is then a
        # correlation (about 0 for unrelated audio, 1 for the same notes),
        # which separates "right place" from "wrong place" far better.
        v = self.ema - self.ema.mean()
        n = np.linalg.norm(v)
        return v / n if n > 0 else v


def stream_features(y, **kw):
    """Run a whole signal through StreamingChroma. Returns (12, frames)."""
    sc = StreamingChroma(**kw)
    n = len(y) // sc.hop
    return np.stack([sc.push(y[i * sc.hop:(i + 1) * sc.hop]) for i in range(n)], axis=1)


def frame_time(i, sr=SR, hop=HOP):
    """Time (s) of the newest sample inside streaming frame i."""
    return (i + 1) * hop / sr
