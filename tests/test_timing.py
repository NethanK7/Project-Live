import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.recognition.timing import StageTimer  # noqa: E402


def test_stage_timer_records_and_summarises():
    t = StageTimer()
    with t.stage("features"):
        time.sleep(0.005)
    with t.stage("identify"):
        time.sleep(0.005)
    with t.stage("features"):
        time.sleep(0.005)

    assert t.last("features") > 0
    assert t.total_last() >= t.last("features") + t.last("identify") - 1e-6
    summary = t.summary()
    assert summary["features"]["n"] == 2
    assert summary["identify"]["n"] == 1
    assert summary["features"]["max_ms"] >= summary["features"]["median_ms"] > 0
