import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.recognition.music.features import HOP, SR  # noqa: E402
from conductor.recognition.music.stream import StreamingChroma, frame_time, stream_features  # noqa: E402


def test_streaming_chroma_handles_silence_and_normalises_tone():
    sc = StreamingChroma()
    silent = sc.push(np.zeros(HOP, dtype=np.float32))
    assert silent.shape == (12,) and np.allclose(silent, 0.0)

    t = np.linspace(0, HOP * 10 / SR, HOP * 10, endpoint=False, dtype=np.float32)
    y = np.sin(2 * np.pi * 440.0 * t).astype(np.float32)
    feats = stream_features(y)
    assert feats.shape == (12, 10)
    assert np.isclose(np.linalg.norm(feats[:, -1]), 1.0, atol=1e-4)
    assert np.isclose(frame_time(0), HOP / SR)
