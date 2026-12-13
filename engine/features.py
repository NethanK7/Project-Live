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


KEY_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
_MAJ = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_MIN = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
_MAJ = (_MAJ - _MAJ.mean()) / np.linalg.norm(_MAJ - _MAJ.mean())
_MIN = (_MIN - _MIN.mean()) / np.linalg.norm(_MIN - _MIN.mean())


def estimate_key(chroma_vec):
    """Estimate musical key (e.g. 'E' or 'Eb') from a 12-bin chroma vector."""
    v = np.asarray(chroma_vec, dtype=np.float64).ravel()
    if v.size != 12 or float(v.sum()) <= 1e-9:
        return None
    v = v - v.mean()
    n = np.linalg.norm(v)
    if n <= 1e-9:
        return None
    v = v / n
    scores = [float(np.dot(v, np.roll(_MAJ, k))) for k in range(12)]
    return KEY_NAMES[int(np.argmax(scores))]


def estimate_tempo(y, sr=SR):
    """Estimate tempo in BPM from an audio array."""
    if len(y) < sr * 3 or float(np.sqrt(np.mean(y ** 2))) < 0.004:
        return None
    t = librosa.feature.tempo(y=y, sr=sr)
    bpm = int(round(float(np.atleast_1d(t)[0])))
    return bpm if 40 <= bpm <= 240 else None
