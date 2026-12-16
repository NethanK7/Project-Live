"""Identify one audio clip against the library.

Usage: python lab/scripts/identify_clip.py path/to/clip.wav
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))   # the repository
from conductor.recognition.music.features import load_audio  # noqa: E402
from conductor.recognition.music.identify import identify  # noqa: E402
from conductor.recognition.music.library import load_library  # noqa: E402
from conductor.recognition.timing import StageTimer  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets

if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python lab/scripts/identify_clip.py <clip.wav>")
    library = load_library(LAB / "results" / "library.npz")
    timer = StageTimer()
    result = identify(load_audio(sys.argv[1]), library, timer)
    result["latency_ms"] = {k: round(v[-1], 1) for k, v in timer.stages.items()}
    print(json.dumps(result, indent=2))
