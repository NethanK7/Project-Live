"""Audio loading and CENS chroma extraction.

CENS (Chroma Energy Normalized Statistics) is used rather than raw chroma
because it is smoothed and quantised, which makes it tolerant to dynamics
and small timing differences between a live performance and a reference
(Caren and Egozy, 2024). CQT-based features are avoided in the live path
because of their extraction cost (Park et al., 2025).
"""
import numpy as np
import librosa

SR = 22050          # analysis sample rate
HOP = 2048          # ~93 ms per frame at 22.05 kHz
PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def load_audio(path, sr=SR, offset=0.0, duration=None):
    y, _ = librosa.load(path, sr=sr, mono=True, offset=offset, duration=duration)
    return y


def cens(y, sr=SR, hop=HOP):
    """Return a (12, frames) CENS matrix."""
    return librosa.feature.chroma_cens(y=y, sr=sr, hop_length=HOP)


def profile(chroma):
    """Global pitch-class profile (12,), unit-normalised. Used for OTI."""
    p = chroma.mean(axis=1)
    n = np.linalg.norm(p)
    return p / n if n > 0 else p


def frames_to_seconds(frames, sr=SR, hop=HOP):
    return frames * hop / sr
