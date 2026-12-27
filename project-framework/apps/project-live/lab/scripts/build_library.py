"""Build the offline reference library from references/*.wav (or mp3/flac)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))   # the repository
from conductor.recognition.music.library import build_library  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets

if __name__ == "__main__":
    ref_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else LAB / "references"
    out = LAB / "results" / "library.npz"
    out.parent.mkdir(exist_ok=True)
    print(f"Indexing {ref_dir} ...")
    meta = build_library(ref_dir, out)
    print(f"Library saved: {len(meta)} songs -> {out}")
