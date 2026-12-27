import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from lab.scripts.train_decision import label_session, predict, train  # noqa: E402


def ai(t, slide, mode="auto", conf=0.9):
    return {"t": t, "kind": "ai", "song": "s", "slide": slide, "mode": mode, "confidence": conf, "margin": conf}


def test_labels_come_from_what_the_operator_did_next():
    ev = [ai(0, 1), ai(10, 2), {"t": 12, "kind": "slide", "song": "s", "slide": 5, "by": "operator"},
          ai(20, 6, mode="assist"), {"t": 21, "kind": "slide", "song": "s", "slide": 6, "by": "take-ai"},
          ai(30, 7, mode="manual")]
    rows = label_session(ev)
    assert [r["label"] for r in rows] == [1, 0, 1]     # kept in auto, corrected, taken; manual silence skipped


def test_model_learns_that_low_confidence_gets_corrected():
    rows = [{**{f: 0.0 for f in ("fit", "hits", "song_score", "song_margin", "next", "asr_ms")},
             "confidence": c, "margin": c, "label": int(c > 0.5)} for c in [i / 100 for i in range(100)]]
    p = predict(train(rows), [rows[10], rows[90]])
    assert p[0] < 0.3 and p[1] > 0.7
