"""Replay tests: the tracker must follow a re-performed song."""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
from engine.features import SR, HOP  # noqa: E402
from engine.stream import stream_features, frame_time  # noqa: E402
from engine.track import OnlineTracker  # noqa: E402
from make_test_audio import SONGS, render  # noqa: E402


def follow(tempo, transpose):
    spec = SONGS["song_a"]
    ref = stream_features(render(spec)[0])
    live = stream_features(render(spec, transpose, tempo, harmonics=(1.0, 0.7, 0.4, 0.2))[0])
    tracker = OnlineTracker(ref, start_frame=0)
    errs = []
    for i in range(live.shape[1]):
        pos, _ = tracker.step(np.roll(live[:, i], -(transpose % 12)))
        true = frame_time(i) * tempo
        if true < frame_time(ref.shape[1] - 1) - 2:
            errs.append(abs(frame_time(pos) - true))
    return np.median(errs)


def test_same_tempo():
    assert follow(1.0, 0) < 0.2


def test_slower_and_transposed():
    assert follow(0.9, 2) < 0.3


def test_faster():
    assert follow(1.12, 0) < 0.3
