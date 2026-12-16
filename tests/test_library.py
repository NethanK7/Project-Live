import sys
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.recognition.music.features import SR  # noqa: E402
from conductor.recognition.music.library import build_library, load_library  # noqa: E402


def test_build_and_load_library_roundtrip(tmp_path):
    refs = tmp_path / "refs"
    refs.mkdir()
    t = np.linspace(0, 2.0, SR * 2, endpoint=False, dtype=np.float32)
    sf.write(refs / "alpha.wav", 0.3 * np.sin(2 * np.pi * 261.63 * t), SR)

    out = tmp_path / "lib.npz"
    meta = build_library(refs, out)
    assert len(meta) == 1 and meta[0]["song_id"] == "alpha"

    loaded = load_library(out)
    assert len(loaded) == 1
    assert loaded[0]["cens"].shape[0] == 12
    assert loaded[0]["profile"].shape == (12,)
