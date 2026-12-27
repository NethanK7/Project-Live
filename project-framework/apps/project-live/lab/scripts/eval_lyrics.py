"""Evaluate lyric following on a real recording.

    uv run python lab/scripts/eval_lyrics.py song.mp3                      # reference made automatically
    uv run python lab/scripts/eval_lyrics.py song.mp3 --lyrics song.txt --truth truth.json

It replays the recording exactly the way the live listener hears it (a
window of WINDOW seconds every STEP seconds), through the same speech model
and LyricTracker, against the song plus a few distractor songs, and reports:

  time to name the song, how much of the time the right words were on
  screen, how early or late each slide change was, and wrong changes.

Without --lyrics/--truth a reference is built from the recording itself by
the larger speech model with the whole song as context (word timestamps):
each line it hears becomes a slide and its first word is the true time.
That reference is close but not perfect, so treat the numbers as estimates.

Transcriptions are cached (--cache), so the tracker can be re-scored in
milliseconds while tuning.
"""
import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
sys.path.insert(0, str(ROOT))
from conductor.model.songs import SAMPLES, parse_text  # noqa: E402
from conductor.recognition.lyrics import LyricIndex, LyricTracker, Transcriber, norm  # noqa: E402

SR = 16000


def reference(y, model):
    """Lyrics and true timing from the recording itself (big model, whole-song context)."""
    from faster_whisper import WhisperModel
    m = WhisperModel(model, device="cpu", compute_type="int8")
    segs, _ = m.transcribe(y, language="en", beam_size=5, word_timestamps=True, vad_filter=False)
    slides, truth = [], []
    for s in segs:
        words = [w for w in (s.words or []) if norm(w.word)]
        if len(words) < 3:
            continue
        slides.append(s.text.strip())
        truth.append({"slide": len(truth), "t": round(words[0].start, 2)})
    return slides, truth


def transcribe_windows(y, model, window, step):
    """[(time the decision happens, heard text)] the way the live listener produces them."""
    tr = Transcriber(model)
    w, st, out, busy = int(window * SR), int(step * SR), [], []
    for end in range(w, len(y), st):
        chunk = y[end - w:end]
        if np.sqrt(np.mean(chunk ** 2)) < 0.004:
            continue
        a = time.time()
        heard = tr.text(chunk)
        busy.append(time.time() - a)
        out.append((round(end / SR + busy[-1], 2), heard))
    return out, float(np.mean(busy))


def candidates(slides, title="target"):
    songs = [{"song_id": "target", "title": title, "slides": slides}]
    songs += [{"song_id": t, "title": t, "slides": [x for sec in parse_text(text) for x in sec["slides"]]}
              for t, _, text in SAMPLES]
    return LyricIndex(songs)


def run(heard_windows, index, tracker_cls=LyricTracker, trace=None, **params):
    tracker = tracker_cls(index)
    for k, v in params.items():
        setattr(tracker, k, v)
    decisions, named = [], None
    for t, heard in heard_windows:
        r = tracker.update(heard)
        if tracker.song and named is None:
            named = (t, tracker.song)
        if r:
            decisions.append((t, r["song"], r["slide"]))
        if trace:
            trace(t, heard, r)
    return decisions, named


def score(decisions, slides, truth, duration):
    starts = sorted((x["t"], x["slide"]) for x in truth)
    text = [norm(x) for x in slides]

    def true_slide(t):
        cur = None
        for s0, sl in starts:
            if t >= s0:
                cur = sl
        return cur

    def same(a, b):          # a repeated chorus is the same slide to the audience
        return a == b or (isinstance(a, int) and isinstance(b, int) and text[a] == text[b])

    shown, i, ok, total = None, 0, 0, 0
    for t in np.arange(starts[0][0], duration, 0.1):
        while i < len(decisions) and decisions[i][0] <= t:
            shown = decisions[i][2] if decisions[i][1] == "target" else ("other", decisions[i][2])
            i += 1
        total += 1
        ok += same(shown, true_slide(t))
    errs = []
    for s0, sl in starts:
        near = [t - s0 for t, song, slide in decisions if song == "target" and same(slide, sl) and abs(t - s0) < 10]
        if near:
            errs.append(min(near, key=abs))
    wrong = sum(1 for t, song, slide in decisions
                if song != "target" or not (same(slide, true_slide(t)) or same(slide, (true_slide(t) or 0) + 1)))
    return {"accuracy": ok / total, "reached": len(errs), "slides": len(starts),
            "median_s": float(np.median(errs)) if errs else None,
            "mean_abs_s": float(np.mean(np.abs(errs))) if errs else None,
            "wrong": wrong, "changes": len(decisions), "true_slide": true_slide}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--lyrics", help="lyrics in Project Live text format (blank line = new slide)")
    ap.add_argument("--truth", help='JSON [{"slide": 0, "t": 12.3}, ...] true start of each slide')
    ap.add_argument("--model", default="base.en")
    ap.add_argument("--ref-model", default="small.en")
    ap.add_argument("--window", type=float, default=5.0)
    ap.add_argument("--step", type=float, default=1.0)
    ap.add_argument("--save", help="reference lyrics/truth file (JSON), made once and reused")
    ap.add_argument("--cache", help="transcribed windows file (JSON), made once and reused")
    ap.add_argument("--trace", action="store_true", help="print every window and decision")
    args = ap.parse_args()

    import librosa
    y, _ = librosa.load(args.audio, sr=SR, mono=True)
    if args.lyrics:
        slides = [t for sec in parse_text(Path(args.lyrics).read_text()) for t in sec["slides"]]
        truth = json.loads(Path(args.truth).read_text())
    elif args.save and Path(args.save).exists():
        ref = json.loads(Path(args.save).read_text())
        slides, truth = ref["slides"], ref["truth"]
    else:
        print(f"Building a reference with {args.ref_model}…")
        slides, truth = reference(y, args.ref_model)
        if args.save:
            Path(args.save).write_text(json.dumps({"slides": slides, "truth": truth}, indent=1))

    key = f"{args.model}|{args.window}|{args.step}"
    cache = json.loads(Path(args.cache).read_text()) if args.cache and Path(args.cache).exists() else {}
    if key in cache:
        windows, busy = cache[key]["windows"], cache[key]["busy"]
    else:
        windows, busy = transcribe_windows(y, args.model, args.window, args.step)
        if args.cache:
            cache[key] = {"windows": windows, "busy": busy}
            Path(args.cache).write_text(json.dumps(cache))

    index = candidates(slides, Path(args.audio).stem)
    tracer = None
    holder = {}
    if args.trace:
        def tracer(t, heard, r):
            ts = holder["m"]["true_slide"](t) if "m" in holder else "?"
            print(f"{t:6.1f}s  true {ts!s:>4}  heard: {heard[:58]:<58} -> {r and (r['slide'], r['why'][:8])}")
        holder["m"] = score([], slides, truth, len(y) / SR)
    decisions, named = run(windows, index, trace=tracer)
    m = score(decisions, slides, truth, len(y) / SR)

    print(f"\n{Path(args.audio).name}: {len(slides)} slides, {len(y) / SR:.0f} s, model {args.model}, "
          f"window {args.window:g} s every {args.step:g} s")
    print(f"  song named:        {'%.1f s (%s)' % named if named else 'never'}   (first line sung at {min(x['t'] for x in truth):.1f} s)")
    print(f"  right words shown: {m['accuracy']:.0%} of the time")
    print(f"  slides reached:    {m['reached']}/{m['slides']}")
    if m["median_s"] is not None:
        print(f"  change timing:     median {m['median_s']:+.1f} s, mean |error| {m['mean_abs_s']:.1f} s  (minus = early)")
    print(f"  wrong changes:     {m['wrong']} of {m['changes']}")
    print(f"  speech model:      {busy:.2f} s per window on this machine")


if __name__ == "__main__":
    main()
