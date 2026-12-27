"""Fit the lyric tracker's settings to real recordings instead of guessing them.

    # once per recording (slow: runs the speech models, then cached):
    uv run python lab/scripts/eval_lyrics.py song.mp3 --save lab/results/eval/song.ref.json --cache lab/results/eval/song.cache.json
    # then, in seconds:
    uv run python lab/scripts/tune_tracker.py lab/results/eval

Tries every combination in GRID on the cached transcriptions and scores it
with eval_lyrics.score. With two or more recordings it also reports
leave-one-out: settings tuned on the others, tested on the one left out, so
the gain is not just the tuning memorising one song.
"""
import itertools
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
sys.path.insert(0, str(ROOT))
from scripts.eval_lyrics import candidates, run, score  # noqa: E402
import conductor.recognition.lyrics as lyr  # noqa: E402

GRID = {
    "SHOW": [0.45, 0.55, 0.65],
    "NO_FIT": [0.01, 0.03, 0.08],
    "STEP": [0.25, 0.35, 0.45],
    "ADVANCE_AT": [0.8, 0.9, 0.97],
}


def objective(m):
    # Right words on screen matters most; every wrong change costs (an audience sees it).
    return m["accuracy"] - 0.02 * m["wrong"]


def evaluate(rec, params):
    p = dict(params)
    lyr.ADVANCE_AT = p.pop("ADVANCE_AT", 0.97)          # module-level setting read by update()
    if "STEP" in p:
        p["STAY"] = lyr.LyricTracker.STAY + lyr.LyricTracker.STEP - p["STEP"]   # keep stay+step as shipped
    decisions, _ = run(rec["windows"], rec["index"], **p)
    return score(decisions, rec["slides"], rec["truth"], rec["duration"])


def load(folder):
    recs = []
    for ref in sorted(Path(folder).glob("*.ref.json")):
        cache = ref.with_name(ref.name.replace(".ref.json", ".cache.json"))
        if not cache.exists():
            continue
        r, c = json.loads(ref.read_text()), json.loads(cache.read_text())
        windows = next(iter(c.values()))["windows"]
        recs.append({"name": ref.name.split(".")[0], "slides": r["slides"], "truth": r["truth"],
                     "windows": windows, "duration": max(t for t, _ in windows) + 1,
                     "index": candidates(r["slides"], ref.name.split(".")[0])})
    return recs


def best(recs, combos):
    return max(combos, key=lambda c: np.mean([objective(evaluate(r, c)) for r in recs]))


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else str(LAB / "results" / "eval")
    recs = load(folder)
    if not recs:
        sys.exit(f"No *.ref.json + *.cache.json pairs in {folder}. Make them with lab/scripts/eval_lyrics.py --save/--cache.")
    keys = list(GRID)
    combos = [dict(zip(keys, v)) for v in itertools.product(*GRID.values())]
    default = {"SHOW": lyr.LyricTracker.SHOW, "NO_FIT": lyr.LyricTracker.NO_FIT,
               "STEP": lyr.LyricTracker.STEP, "ADVANCE_AT": lyr.ADVANCE_AT}

    def line(r, c):
        m = evaluate(r, c)
        return f"{m['accuracy']:.0%} right words, {m['wrong']}/{m['changes']} wrong changes"

    tuned = best(recs, combos)
    print(f"{len(recs)} recordings, {len(combos)} settings tried\n")
    print(f"default: {default}\ntuned:   {tuned}\n")
    for r in recs:
        print(f"  {r['name']:20s} default {line(r, default)}  |  tuned {line(r, tuned)}")
    if len(recs) > 1:
        print("\nleave-one-out (tuned without the song it is tested on):")
        for i, r in enumerate(recs):
            c = best(recs[:i] + recs[i + 1:], combos)
            print(f"  {r['name']:20s} {line(r, c)}   with {c}")
    lyr.ADVANCE_AT = default["ADVANCE_AT"]


if __name__ == "__main__":
    main()
