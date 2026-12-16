import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.recognition.music.features import HOP, SR, estimate_key, estimate_tempo, frames_to_seconds, profile  # noqa: E402
from conductor.recognition.music.stream import StreamingChroma  # noqa: E402


def _chord(freqs, seconds=5.0, bpm=None):
    t = np.linspace(0, seconds, int(SR * seconds), endpoint=False, dtype=np.float32)
    env = 0.5 + 0.5 * np.sin(2 * np.pi * (bpm / 60.0) * t) if bpm else 1.0
    y = env * sum(np.sin(2 * np.pi * f * t) for f in freqs)
    return (y / max(1.0, float(np.max(np.abs(y))))).astype(np.float32)


def test_estimate_key_detects_major_triads_and_ignores_silence():
    assert estimate_key(np.zeros(12)) is None
    for expected, freqs in (("E", [329.63, 415.30, 493.88]), ("G", [392.00, 493.88, 587.33])):
        y = _chord(freqs, seconds=3.0)
        sc = StreamingChroma()
        for i in range(0, len(y) - HOP, HOP):
            sc.push(y[i:i + HOP])
        assert estimate_key(sc.ema) == expected


def test_estimate_tempo_detects_pulse_and_rejects_short_or_silent():
    assert estimate_tempo(np.zeros(SR * 4, dtype=np.float32)) is None
    assert estimate_tempo(np.ones(SR, dtype=np.float32) * 0.1) is None
    bpm = estimate_tempo(_chord([261.63, 329.63, 392.00], seconds=6.0, bpm=120))
    assert bpm is not None and 115 <= bpm <= 125


def test_profile_and_frames_to_seconds():
    chroma = np.array([[1.0, 1.0]] + [[0.0, 0.0]] * 11)
    p = profile(chroma)
    assert np.isclose(np.linalg.norm(p), 1.0) and np.isclose(p[0], 1.0)
    assert np.isclose(frames_to_seconds(10), 10 * HOP / SR)
