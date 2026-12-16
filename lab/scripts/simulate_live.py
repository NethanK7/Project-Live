"""Milestone 2: simulated live performance.

A full "live" version of each song (different timbre, key, tempo, noise)
is fed to the engine one 93 ms block at a time, exactly as a sound card
would deliver it. The engine:
  1. buffers the first few seconds, then identifies song + key (M1 code)
  2. hands the position to the online tracker
  3. reports the position and section after every block

Usage:
  python lab/scripts/simulate_live.py                 # all songs x all variants
  python lab/scripts/simulate_live.py --watch song_c combo   # print one run as it goes
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(LAB / "scripts"))
from conductor.recognition.music.features import SR, HOP, load_audio  # noqa: E402
from conductor.recognition.music.identify import identify  # noqa: E402
from conductor.recognition.music.library import load_library  # noqa: E402
from conductor.recognition.music.stream import StreamingChroma, stream_features, frame_time  # noqa: E402
from conductor.recognition.timing import StageTimer  # noqa: E402
from conductor.recognition.music.track import OnlineTracker  # noqa: E402
from make_test_audio import SONGS, STRUCTURE, VARIANTS, render  # noqa: E402

IDENT_AFTER = 8.0     # seconds of audio collected before identifying


def ref_sections(spec):
    """[(start_sec, name)] of each section in the reference (100 bpm)."""
    out, beat, pos = [], 0.6, 0
    for i, name in enumerate(STRUCTURE):
        out.append((pos * beat, f"{name} ({i + 1}/{len(STRUCTURE)})"))
        pos += sum(d for (_, _, d) in spec[name])
    return out


def section_at(sections, t):
    name = sections[0][1]
    for start, n in sections:
        if t >= start:
            name = n
    return name


def run(song_id, variant, library, track_refs, timer, watch=False):
    spec = SONGS[song_id]
    live, _ = render(spec, variant["transpose"], variant["tempo"],
                     harmonics=(1.0, 0.7, 0.4, 0.2), noise_snr_db=variant["snr"])
    sections = ref_sections(spec)
    chroma, tracker, ident = StreamingChroma(), None, None
    ident_frame = int(IDENT_AFTER * SR / HOP)
    errs, sec_ok, log = [], [], []
    ref_len = track_refs[song_id].shape[1]

    for i in range(len(live) // HOP):
        block = live[i * HOP:(i + 1) * HOP]          # <- what the sound card hands us
        with timer.stage("chroma"):
            x = chroma.push(block)

        if tracker is None:
            if i + 1 < ident_frame:
                continue
            # We started listening when the song started, so the band cannot be
            # further in than elapsed time x a generous tempo margin.
            ident = identify(live[:(i + 1) * HOP], library, timer,
                             max_position_sec=frame_time(i) * 1.3 + 1.0)
            shift = ident["transposition"] % 12
            start = int(ident["position_sec"] * SR / HOP)
            tracker = OnlineTracker(track_refs[ident["song_id"]], start_frame=start)
            if watch:
                print(f"[{frame_time(i):5.1f}s] IDENTIFIED {ident['song_id']}  "
                      f"key shift {ident['transposition']:+d}  conf {ident['confidence']:.2f}  "
                      f"-> start tracking at {ident['position_sec']:.1f}s")
            continue

        with timer.stage("track"):
            pos, cost = tracker.step(np.roll(x, -shift))   # undo the key change
        t_live = frame_time(i)
        t_pred = frame_time(pos)
        t_true = t_live * variant["tempo"]                 # where the reference really is
        if t_true > frame_time(ref_len - 1):
            break
        errs.append(t_pred - t_true)
        sec_ok.append(section_at(sections, t_pred) == section_at(sections, t_true))
        log.append((t_live, t_pred, t_true))
        if watch and len(errs) % 22 == 0:                  # about every 2 s
            print(f"[{t_live:5.1f}s] ref pos {t_pred:5.1f}s (true {t_true:5.1f}s, "
                  f"err {t_pred - t_true:+.2f}s)  {section_at(sections, t_pred):<14} match {1 - cost:.2f}")

    a = np.abs(errs)
    return {"song": song_id, "variant": variant["name"],
            "song_ok": ident["song_id"] == song_id,
            "key_ok": ident["transposition"] == variant["transpose"],
            "median_err": float(np.median(a)), "p95_err": float(np.percentile(a, 95)),
            "max_err": float(a.max()), "section_acc": float(np.mean(sec_ok)), "log": log}


def plot(results, song_id, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, (a, b) = plt.subplots(1, 2, figsize=(12, 4.5))
    for r in (r for r in results if r["song"] == song_id):
        t, p, tr = np.array(r["log"]).T
        line, = a.plot(t, p, lw=1.6, label=r["variant"])
        a.plot(t, tr, lw=0.8, ls="--", color=line.get_color())
        b.plot(t, p - tr, lw=1.2, color=line.get_color(), label=r["variant"])
    a.set(title=f"{song_id}: tracked position (solid) vs truth (dashed)",
          xlabel="live time (s)", ylabel="position in reference (s)")
    b.set(title="position error", xlabel="live time (s)", ylabel="predicted - true (s)")
    b.axhline(0, color="grey", lw=0.6)
    a.legend(fontsize=8); a.grid(alpha=0.3); b.grid(alpha=0.3)
    fig.tight_layout(); fig.savefig(path, dpi=130)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--watch", nargs=2, metavar=("SONG", "VARIANT"))
    args = ap.parse_args()

    library = load_library(LAB / "results" / "library.npz")
    # Offline prep: reference features in the same streaming format as live.
    track_refs = {m["song_id"]: stream_features(load_audio(str(LAB / "references" / m["file"])))
                  for m in library}
    timer = StageTimer()

    if args.watch:
        v = next(v for v in VARIANTS if v["name"] == args.watch[1])
        run(args.watch[0], v, library, track_refs, timer, watch=True)
        return

    results = [run(s, v, library, track_refs, timer) for s in SONGS for v in VARIANTS]
    print(f"\n{'variant':<11}{'song ID':>9}{'key':>6}{'median err':>12}{'p95 err':>10}{'worst':>8}{'section':>9}")
    print("-" * 65)
    for v in VARIANTS:
        rs = [r for r in results if r["variant"] == v["name"]]
        n = len(rs)
        print(f"{v['name']:<11}{sum(r['song_ok'] for r in rs)/n:>9.0%}{sum(r['key_ok'] for r in rs)/n:>6.0%}"
              f"{np.mean([r['median_err'] for r in rs]):>11.2f}s{np.mean([r['p95_err'] for r in rs]):>9.2f}s"
              f"{max(r['max_err'] for r in rs):>7.2f}s{np.mean([r['section_acc'] for r in rs]):>9.1%}")
    s = timer.summary()
    print(f"\nPer 93 ms block: chroma {s['chroma']['median_ms']:.2f} ms, track {s['track']['median_ms']:.3f} ms "
          f"(worst {s['chroma']['max_ms'] + s['track']['max_ms']:.1f} ms).  "
          f"Identify once: {s['identify']['median_ms'] + s['features']['median_ms']:.0f} ms")
    out = LAB / "results"
    plot(results, "song_c", out / "m2_tracking.png")
    for r in results:
        r.pop("log")
    (out / "m2_results.json").write_text(json.dumps(results, indent=2))
    print(f"Plot: {out / 'm2_tracking.png'}   Details: {out / 'm2_results.json'}")


if __name__ == "__main__":
    main()
