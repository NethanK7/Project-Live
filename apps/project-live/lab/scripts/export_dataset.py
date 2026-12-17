"""Cut recordings into (audio clip, words sung) pairs for fine-tuning Whisper (training/finetune_whisper_colab.ipynb).

    uv run python lab/scripts/export_dataset.py                                 # every taught song with cues
    uv run python lab/scripts/export_dataset.py --rec lab/results/eval/holy_forever.ref.json "Holy Forever.mp3"

Sources:
  taught songs  <library>/refs/<id>.wav + the slide clicks made while teaching + the typed lyrics (best labels)
  --rec         a reference file from eval_lyrics.py --save and its audio. Its words came from a bigger
                speech model, so check and correct the "slides" in the JSON before trusting them

Writes dataset/clips/*.wav (16 kHz mono), dataset/metadata.csv (file_name,text,song) and dataset.zip.
Upload dataset.zip to Colab. The notebook holds whole songs out for testing, using the song column.
"""
import argparse
import csv
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402

SR = 16000
MAX_SEC = 28.0          # Whisper hears at most 30 s
MIN_SEC = 1.5
LEAD = 0.3              # start a clip this much before the slide's time: the first word is often early


def segments(y, starts, texts):
    """[(audio, text)] one per slide: from its start to the next slide's start."""
    starts = sorted(starts)
    out = []
    for k, (t, slide) in enumerate(starts):
        end = starts[k + 1][0] if k + 1 < len(starts) else len(y) / SR
        a, b = max(0.0, t - LEAD), min(end, t - LEAD + MAX_SEC)
        text = " ".join(texts[slide].split())
        if b - a >= MIN_SEC and text:
            out.append((y[int(a * SR):int(b * SR)], text))
    return out


def taught():
    """(song id, audio path, [(t, slide)], slide texts) for every song taught with slide clicks."""
    for p in sorted(songlib.SONG_DIR.glob("*.json")):
        s = json.loads(p.read_text())
        wav = songlib.REF_DIR / f"{s['id']}.wav"
        if s.get("cues") and wav.exists():
            yield s["id"], wav, [(c["t"], c["slide"]) for c in s["cues"]], [x["text"] for x in songlib.flat(s)]


def main():
    import librosa
    import soundfile as sf
    ap = argparse.ArgumentParser()
    ap.add_argument("--rec", nargs=2, action="append", default=[], metavar=("REF_JSON", "AUDIO"))
    ap.add_argument("--out", default=str(LAB / "dataset"))
    args = ap.parse_args()

    sources = list(taught())
    for ref, audio in args.rec:
        r = json.loads(Path(ref).read_text())
        sources.append((Path(ref).name.split(".")[0], Path(audio), [(x["t"], x["slide"]) for x in r["truth"]], r["slides"]))
    if not sources:
        sys.exit("Nothing to export: teach songs (Teach, click each slide as it is sung) or pass --rec.")

    out = Path(args.out)
    shutil.rmtree(out, ignore_errors=True)
    (out / "clips").mkdir(parents=True)
    rows = []
    for song, audio, starts, texts in sources:
        y, _ = librosa.load(audio, sr=SR, mono=True)
        for i, (clip, text) in enumerate(segments(y, starts, texts)):
            name = f"clips/{song}_{i:03d}.wav"
            sf.write(out / name, clip, SR)
            rows.append({"file_name": name, "text": text, "song": song})
        print(f"  {song}: {sum(r['song'] == song for r in rows)} clips")
    with open(out / "metadata.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["file_name", "text", "song"])
        w.writeheader()
        w.writerows(rows)
    zip_path = shutil.make_archive(str(out), "zip", out)
    print(f"{len(rows)} clips from {len(sources)} songs -> {zip_path}")


if __name__ == "__main__":
    main()
