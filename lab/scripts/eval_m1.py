"""Milestone 1 evaluation: song ID accuracy, transposition accuracy,
position error and per-stage latency across live-style variants.

Writes results/m1_results.csv and prints a summary table.
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))   # the repository
from conductor.recognition.music.features import load_audio  # noqa: E402
from conductor.recognition.music.identify import identify  # noqa: E402
from conductor.recognition.music.library import load_library  # noqa: E402
from conductor.recognition.timing import StageTimer  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets


def main():
    library = load_library(LAB / "results" / "library.npz")
    truth = json.loads((LAB / "queries" / "truth.json").read_text())
    timer = StageTimer()
    rows = []
    for t in truth:
        r = identify(load_audio(str(LAB / "queries" / t["file"])), library, timer)
        rows.append({
            "file": t["file"], "variant": t["variant"],
            "true_song": t["song_id"], "pred_song": r["song_id"],
            "song_ok": r["song_id"] == t["song_id"],
            "true_shift": t["transposition"], "pred_shift": r["transposition"],
            "shift_ok": r["transposition"] == t["transposition"],
            "pos_err_s": round(abs(r["position_sec"] - t["true_end_sec"]), 2),
            "confidence": r["confidence"],
            "feat_ms": round(timer.last("features"), 1),
            "ident_ms": round(timer.last("identify"), 1),
        })

    out = LAB / "results" / "m1_results.csv"
    with out.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)

    by = defaultdict(list)
    for r in rows:
        by[r["variant"]].append(r)
    print(f"\n{'variant':<11}{'song ID':>9}{'key':>7}{'pos err (s)':>13}{'conf':>7}")
    print("-" * 47)
    for v, rs in by.items():
        n = len(rs)
        print(f"{v:<11}{sum(r['song_ok'] for r in rs)/n:>9.0%}"
              f"{sum(r['shift_ok'] for r in rs)/n:>7.0%}"
              f"{sorted(r['pos_err_s'] for r in rs)[n//2]:>13.2f}"
              f"{sum(r['confidence'] for r in rs)/n:>7.2f}")
    n = len(rows)
    print("-" * 47)
    print(f"{'OVERALL':<11}{sum(r['song_ok'] for r in rows)/n:>9.0%}"
          f"{sum(r['shift_ok'] for r in rows)/n:>7.0%}")
    s = timer.summary()
    print(f"\nLatency per 10 s clip (median): features {s['features']['median_ms']:.0f} ms, "
          f"identify {s['identify']['median_ms']:.0f} ms over {len(library)} songs")
    print(f"Detailed results: {out}")


if __name__ == "__main__":
    main()
