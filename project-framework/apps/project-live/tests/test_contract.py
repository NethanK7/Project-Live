"""The window's contract (apps/project-live/contract/) matches the engine's code.
After changing a command or the state, regenerate it: PL_UPDATE_CONTRACT=1 uv run pytest -k contract"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.app import Conductor  # noqa: E402
from conductor.model import songs as songlib  # noqa: E402
from project_framework import contract  # noqa: E402

DIR = Path(__file__).resolve().parents[1] / "contract"


def test_the_contract_matches_the_engine(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    monkeypatch.setenv("PL_NO_MONITOR", "1")
    files = contract.files(Conductor(lambda m: None))
    if os.environ.get("PL_UPDATE_CONTRACT"):
        for name, text in files.items():
            (DIR / name).write_text(text)
    for name, text in files.items():
        assert (DIR / name).read_text() == text, f"contract/{name} is out of date: PL_UPDATE_CONTRACT=1 uv run pytest -k contract"
    cmds = contract.describe(Conductor(lambda m: None))
    assert cmds["go"]["params"]["slide"] == {"type": "number", "required": True}
    assert cmds["light_launch"]["module"] == "lights"
