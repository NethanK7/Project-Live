"""The stage designer's data: whatever the window sends is cleaned before it is stored, and fixtures
keep their place in 3D."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.model import songs as songlib  # noqa: E402
from conductor.model.show import Show  # noqa: E402
from conductor.modules.lights.console import Lights  # noqa: E402
from conductor.modules.lights.stage import clean_stage  # noqa: E402


def test_a_stage_from_the_window_is_cleaned():
    s = clean_stage({"width": 999, "depth": "x", "floor": "lava", "haze": -3, "objects": [
        {"type": "led", "x": 1, "y": 2, "z": -3, "content": "slides"},
        {"type": "led", "id": "dup"}, {"type": "truss", "id": "dup", "w": 0},
        {"type": "rocket"}, "not an object", {"type": "person", "x": 1e9}]})
    assert s["width"] == 60 and s["depth"] == 8.0 and s["floor"] == "gloss" and s["haze"] == 0
    types = [o["type"] for o in s["objects"]]
    assert types == ["led", "led", "truss", "person"]                       # unknown things are dropped
    assert s["objects"][0]["content"] == "slides" and s["objects"][1]["content"] == "look"
    assert len({o["id"] for o in s["objects"]}) == 4                         # ids stay unique
    assert s["objects"][2]["w"] == 0.05 and s["objects"][3]["x"] == 60      # sizes and places are clamped
    assert clean_stage(None)["objects"] == []


def test_the_stage_and_fixture_positions_are_saved_with_the_show(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    L = Lights(Show())
    L.stage_set({"preset": "arena", "width": 16, "objects": [{"type": "truss", "x": 0, "y": 6, "z": -2}]})
    L.patch_add("wash16", count=1, universe=1)
    fid = L.cfg["fixtures"][-1]["id"]
    L.fixture_set(fid, {"pos": [1.5, 6.2, -2], "rot": [20, 400]})
    L.fixture_set(fid, {"name": "Mover"})                                     # an edit elsewhere keeps the place
    f = next(f for f in L.cfg["fixtures"] if f["id"] == fid)
    assert f["pos"] == [1.5, 6.2, -2.0] and f["rot"] == [20.0, 360.0]
    L.fixture_set(fid, {"pos": [1, "x", 2]})                                  # nonsense is not stored
    assert next(f for f in L.cfg["fixtures"] if f["id"] == fid)["pos"] is None
    st = L.state()["stage"]
    assert st["preset"] == "arena" and st["width"] == 16 and st["objects"][0]["type"] == "truss"
