"""Turn session logs into training data, and train the "go live or stage it" decision model.

    uv run python lab/scripts/train_decision.py                     # ~/Documents/Project Live/sessions
    uv run python lab/scripts/train_decision.py --csv rows.csv      # also save the labelled rows

Every AI decision ("ai" event) gets a label from what the operator did next:
  correct  the operator took it (Take), clicked the same slide, or let it stand in Auto
  wrong    the operator clicked a different slide within LABEL_SEC
  unknown  Manual/Assist with no operator reaction (skipped: silence is not agreement there)

The model is logistic regression on the evidence the tracker logged
(belief, margin, fit score, ...). Its output replaces Show.AUTO_MIN, the
hand-set confidence gate, once there are enough sessions to trust it.
"""
import argparse
import csv
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
sys.path.insert(0, str(ROOT))

LABEL_SEC = 8.0
FEATURES = ["confidence", "margin", "fit", "hits", "song_score", "song_margin", "next", "asr_ms"]


def label_session(events):
    """[{features..., "label": 0|1}] for one session's events (time-ordered)."""
    rows = []
    for i, e in enumerate(events):
        if e.get("kind") != "ai":
            continue
        reaction = next((x for x in events[i + 1:]
                         if x.get("kind") == "slide" and x.get("by") != "auto" and x["t"] - e["t"] <= LABEL_SEC), None)
        if reaction is not None:
            label = int(reaction["song"] == e["song"] and reaction["slide"] == e["slide"])
        elif e.get("mode") == "auto":
            label = 1
        else:
            continue
        heard = next((x for x in reversed(events[:i]) if x.get("kind") == "heard"), {})
        row = {f: float(e.get(f, heard.get(f, 0)) or 0) for f in FEATURES}
        rows.append({**row, "mode": e.get("mode", ""), "label": label})
    return rows


def load(folder):
    rows = []
    for f in sorted(Path(folder).glob("*.jsonl")):
        events = []
        for line in f.read_text().splitlines():
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                pass                               # a crash can leave half a line
        rows += label_session(sorted(events, key=lambda x: x.get("t", 0)))
    return rows


def train(rows, steps=3000, lr=0.1, l2=1e-3):
    """Logistic regression with plain numpy. Returns (weights, bias, mean, std)."""
    X = np.array([[r[f] for f in FEATURES] for r in rows], dtype=float)
    y = np.array([r["label"] for r in rows], dtype=float)
    mu, sd = X.mean(0), X.std(0) + 1e-9
    Z = (X - mu) / sd
    w, b = np.zeros(Z.shape[1]), 0.0
    for _ in range(steps):
        p = 1 / (1 + np.exp(-(Z @ w + b)))
        w -= lr * (Z.T @ (p - y) / len(y) + l2 * w)
        b -= lr * float(np.mean(p - y))
    return w, b, mu, sd


def predict(model, rows):
    w, b, mu, sd = model
    X = np.array([[r[f] for f in FEATURES] for r in rows], dtype=float)
    return 1 / (1 + np.exp(-(((X - mu) / sd) @ w + b)))


def main():
    from conductor.model.songs import base
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", nargs="?", default=str(base() / "sessions"))
    ap.add_argument("--csv")
    args = ap.parse_args()
    rows = load(args.folder)
    if args.csv and rows:
        with open(args.csv, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
    n, good = len(rows), sum(r["label"] for r in rows)
    print(f"{n} labelled AI decisions from {args.folder}" + (f": {good} right, {n - good} corrected ({good / n:.0%} right)" if n else ""))
    if n < 50 or good in (0, n):
        print("Not enough data to train yet (need 50+ decisions with some corrections). Run real rehearsals with Listen on.")
        return
    # Hold out the last 25% (later sessions) to test on decisions the model has not seen.
    cut = int(n * 0.75)
    model = train(rows[:cut])
    p = predict(model, rows[cut:])
    y = np.array([r["label"] for r in rows[cut:]])
    gate = np.array([r["confidence"] >= 0.7 for r in rows[cut:]])     # today's hand-set Show.AUTO_MIN
    print(f"held-out accuracy: model {np.mean((p >= 0.5) == y):.0%}   hand-set gate {np.mean(gate == y):.0%}   (n={len(y)})")
    for f, wt in sorted(zip(FEATURES, model[0]), key=lambda x: -abs(x[1])):
        print(f"  {f:12s} {wt:+.2f}")


if __name__ == "__main__":
    main()
