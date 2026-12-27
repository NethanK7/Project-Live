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
        {"type": "led", "x": 1, "y": 2, "z": -3, "content": "slides", "color": "#ff0000", "media": "m1"},
        {"type": "led", "id": "dup"}, {"type": "truss", "id": "dup", "w": 0},
        {"type": "rocket"}, "not an object", {"type": "person", "x": 1e9}]})
    assert s["width"] == 60 and s["depth"] == 8.0 and s["floor"] == "gloss" and s["haze"] == 0
    types = [o["type"] for o in s["objects"]]
    assert types == ["led", "led", "truss", "person"]                       # unknown things are dropped
    assert s["objects"][0]["content"] == "slides" and s["objects"][1]["content"] == "look"
    assert s["objects"][0]["color"] == "#ff0000" and s["objects"][0]["media"] == "m1" and s["objects"][1]["color"] is None
    assert len({o["id"] for o in s["objects"]}) == 4                         # ids stay unique
    assert s["objects"][2]["w"] == 0.05 and s["objects"][3]["x"] == 60      # sizes and places are clamped
    assert clean_stage(None)["objects"] == [] and clean_stage(None)["preset"] == ""          # never designed
    assert clean_stage({"shape": "round"})["shape"] == "round" and clean_stage({"shape": "blob"})["shape"] == "end"
    assert clean_stage({"objects": [{"type": "riser", "color": "red; x"}]})["objects"][0]["color"] is None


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


def test_an_empty_stage_from_before_the_designer_counts_as_never_designed(tmp_path, monkeypatch):
    import json
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    (tmp_path / "lighting.json").write_text(json.dumps({"version": 2, "fixtures": [], "stage": {"preset": "club", "objects": []}}))
    assert Lights(Show()).state()["stage"]["preset"] == ""            # the window builds a real stage for it
    (tmp_path / "lighting.json").write_text(json.dumps({"version": 2, "fixtures": [], "stage": {"preset": "club", "objects": [{"type": "truss"}]}}))
    assert Lights(Show()).state()["stage"]["preset"] == "club"        # a designed stage is left alone


def test_adding_more_of_a_kind_joins_its_group_and_numbers_on(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    L = Lights(Show())
    L.patch_add("beam", count=2)
    L.patch_add("beam", count=1)                          # one more, dropped in from the Stage designer
    beams = [f for f in L.cfg["fixtures"] if f["profile"] == "beam"]
    assert [f["name"] for f in beams] == ["Moving head beam 1", "Moving head beam 2", "Moving head beam 3"]
    groups = [g for g in L.cfg["groups"] if g["name"] == "Moving head beam"]
    assert len(groups) == 1 and groups[0]["fixtures"] == [f["id"] for f in beams]
    L.patch_add("beam", count=2, group="Floor package")      # a lighting position names its own group
    assert next(g for g in L.cfg["groups"] if g["name"] == "Floor package")["fixtures"] == [f["id"] for f in L.cfg["fixtures"][-2:]]


def test_new_fixtures_join_the_looks_and_parts_can_be_locked(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    L = Lights(Show())
    main = L.cfg["cuelists"][0]
    before = {c["id"]: dict(c["values"]) for c in main["cues"]}
    L.patch_add("drgb", count=2)                          # added after the looks were recorded
    new = [f["id"] for f in L.cfg["fixtures"][-2:]]
    assert L.cues_fill(main["id"]) > 0
    for c in main["cues"]:
        if before[c["id"]]:
            assert all(str(fid) in c["values"] for fid in new)
            assert c["values"][str(new[0])] in list(before[c["id"]].values())     # a copy of a light already in the look
    assert L.cues_fill(main["id"]) == 0                   # nothing left to fill
    st = clean_stage({"objects": [{"type": "truss", "locked": 1, "hidden": True}, {"type": "riser"}]})
    assert st["objects"][0]["locked"] and st["objects"][0]["hidden"] and not st["objects"][1]["locked"]


def test_new_stage_instruments_and_beat_mic_kill_switch(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setattr(songlib, "base", lambda: tmp_path)
    # Every new realistic instrument type survives clean_stage with its colour and sensible dimensions.
    st = clean_stage({"objects": [
        {"type": "acoustic", "color": "#c88e52"},
        {"type": "electric", "color": "#b21828"},
        {"type": "lespaul", "color": "#b86a1c"},
        {"type": "bass", "color": "#16396e"},
        {"type": "bassamp", "color": "#1a1d26"},
        {"type": "synth", "color": "#16161a"},
    ]})
    assert [o["type"] for o in st["objects"]] == ["acoustic", "electric", "lespaul", "bass", "bassamp", "synth"]
    assert st["objects"][0]["color"] == "#c88e52"
    assert st["objects"][3]["h"] > st["objects"][1]["h"]    # bass guitar is taller (longer scale) than electric

    # Beat mic kill switch: turning listen off clears active reactivity and ignores subsequent audio blocks.
    import numpy as np
    L = Lights(Show())
    loud = np.sin(np.linspace(0, 40 * np.pi, 1024, dtype=np.float32)) * 0.9
    assert L.cfg["listen"] is True
    L.hear(loud, now=1.0)
    assert L.react.heard == 1.0
    L.set("listen", False)
    assert L.cfg["listen"] is False and L.react.heard == 0.0
    assert all(v == 0.0 for v in L.react.level.values())
    L.hear(loud, now=2.0)
    assert L.react.heard == 0.0                              # muted: live mic noise is ignored
    L.set("listen", True)
    L.hear(loud, now=3.0)
    assert L.react.heard == 3.0                              # unmuted: reacts again
