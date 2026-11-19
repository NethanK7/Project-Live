"""Identify one audio clip against the library.

Usage: python scripts/identify_clip.py path/to/clip.wav
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine.features import load_audio  # noqa: E402
from engine.identify import identify  # noqa: E402
from engine.library import load_library  # noqa: E402
from engine.timing import StageTimer  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]

if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python scripts/identify_clip.py <clip.wav>")
    library = load_library(ROOT / "results" / "library.npz")
    timer = StageTimer()
    result = identify(load_audio(sys.argv[1]), library, timer)
    result["latency_ms"] = {k: round(v[-1], 1) for k, v in timer.stages.items()}
    print(json.dumps(result, indent=2))
