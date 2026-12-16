import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.recognition.music.features import SR, cens, profile  # noqa: E402
from conductor.recognition.music.identify import identify, oti_shifts, signed  # noqa: E402


def _chord_audio(freqs, seconds=4.0, sr=SR):
    t = np.linspace(0, seconds, int(sr * seconds), endpoint=False, dtype=np.float32)
    y = sum(np.sin(2 * np.pi * f * t) for f in freqs).astype(np.float32)
    return y / max(1.0, float(np.max(np.abs(y))))


def test_signed_maps_semitone_shifts():
    assert [signed(k) for k in range(12)] == [0, 1, 2, 3, 4, 5, 6, -5, -4, -3, -2, -1]


def test_oti_shifts_finds_transposition():
    ref = np.zeros(12)
    ref[[0, 4, 7]] = [1.0, 0.8, 0.9]  # C major triad profile
    ref /= np.linalg.norm(ref)
    q = np.roll(ref, 3)               # transposed up +3 semitones (Eb major)
    top, _ = oti_shifts(ref, q, top=1)
    assert top[0] == 3


def test_identify_matches_song_and_transposition():
    c_maj = _chord_audio([261.63, 329.63, 392.00], seconds=6.0)
    f_min = _chord_audio([174.61, 207.65, 261.63], seconds=6.0)
    lib = []
    for sid, y in (("song-c", c_maj), ("song-fm", f_min)):
        c = cens(y)
        lib.append({"song_id": sid, "cens": c, "profile": profile(c)})

    # Query is song-c transposed up +2 semitones (D major)
    d_maj = _chord_audio([293.66, 369.99, 440.00], seconds=5.0)
    res = identify(d_maj, lib)
    assert res["song_id"] == "song-c"
    assert res["transposition"] == 2
    assert res["cost"] < 0.05
