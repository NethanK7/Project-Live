"""Offline reference library.

Everything expensive happens here, before the show, so the live path only
compares the incoming audio against precomputed features.
"""
import json
from pathlib import Path

import numpy as np

from .features import load_audio, cens, profile

AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a"}


def build_library(ref_dir, out_path):
    ref_dir = Path(ref_dir)
    songs = sorted(p for p in ref_dir.iterdir() if p.suffix.lower() in AUDIO_EXT)
    if not songs:
        raise SystemExit(f"No audio files found in {ref_dir}")

    arrays, meta = {}, []
    for i, path in enumerate(songs):
        c = cens(load_audio(str(path)))
        arrays[f"cens_{i}"] = c
        arrays[f"prof_{i}"] = profile(c)
        meta.append({"index": i, "song_id": path.stem, "file": path.name,
                     "frames": int(c.shape[1])})
        print(f"  indexed {path.stem}: {c.shape[1]} frames")

    np.savez_compressed(out_path, **arrays)
    Path(out_path).with_suffix(".json").write_text(json.dumps(meta, indent=2))
    return meta


def load_library(path):
    data = np.load(path)
    meta = json.loads(Path(path).with_suffix(".json").read_text())
    for m in meta:
        m["cens"] = data[f"cens_{m['index']}"]
        m["profile"] = data[f"prof_{m['index']}"]
    return meta
