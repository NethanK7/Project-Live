"""Song timelines: the vibe, the analysis, generated lanes, playback,
the hit cap, and the patch planner moving fixtures to the next universe."""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402
from conductor.model.show import Show  # noqa: E402
from conductor.modules.lights.console import Lights  # noqa: E402
from conductor.modules.lights.timeline import beat_at, parse_vibe  # noqa: E402
from project_framework.kits.audio.analysis import analyse  # noqa: E402

SR = 22050


def song_audio(path, bpm=120):
    """24 s quiet intro (soft pad), then 24 s of a loud drop with a kick on every beat."""
    t = np.arange(int(48 * SR)) / SR
    pad = 0.05 * np.sin(2 * np.pi * 220 * t) * (t < 24)
    drop = (t >= 24) * (0.3 * np.sin(2 * np.pi * 110 * t) + 0.2 * np.sign(np.sin(2 * np.pi * 330 * t)))
    kick = np.zeros_like(t)
    for b in np.arange(0, 48, 60 / bpm):
        i = int(b * SR)
        n = int(0.08 * SR)
        kick[i:i + n] += (0.9 if b >= 24 else 0.15) * np.sin(2 * np.pi * 60 * np.arange(n) / SR) * np.exp(-np.arange(n) / (0.02 * SR))
    y = (pad + drop + kick).astype(np.float32)
    sf.write(path, y, SR)
    return y


def test_vibe_words_become_settings():
    v = parse_vibe("Warm and moody — build slowly, then hit hard on the drop")
    assert v["palette"][0] == "#ff8a1e" and v["build"] == "slow" and v["hits"] and v["strobe"] >= 0.7
    assert {"warm", "moody", "slow build", "hit hard on the drop"} <= set(v["understood"])
    calm = parse_vibe("calm worship, blue and purple, no strobe, still")
    assert calm["palette"][:2] == ["#1e56ff", "#7a2cff"] and calm["strobe"] == 0 and not calm["hits"] and calm["movement"] == 0


def test_analysis_finds_the_tempo_the_quiet_intro_and_the_drop(tmp_path):
    y = song_audio(tmp_path / "s.wav")
    a = analyse(y, SR)
    assert abs(a["bpm"] - 120) < 6 or abs(a["bpm"] - 60) < 3
    assert a["duration"] == 48.0 and len(a["wave"]) == 800 and len(a["beats"]) > 40
    kinds = [s["kind"] for s in a["sections"]]
    assert kinds[0] == "intro" and "drop" in kinds
    drop = next(s for s in a["sections"] if s["kind"] == "drop")
    assert 20 <= drop["start"] <= 28 and drop["energy"] > a["sections"][0]["energy"]


def make(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    L = Lights(Show())
    L.set("reactive", 0)
    return L


def test_generate_writes_lanes_for_the_rig_and_plays_them(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.patch_add("strobe", count=2, universe=1)
    L.patch_add("wash16", count=2, universe=1)
    song_audio(tmp_path / "s.wav")
    L.tl_audio("s1", str(tmp_path / "s.wav"))
    L.tl_analyse("s1")
    L.tl_generate("s1", "warm and moody, build slowly, hit hard on the drop")
    tl = L.cfg["timelines"]["s1"]
    roles = {ln["role"] for ln in tl["lanes"]}
    assert roles == {"wash", "strobe", "movers"}
    strobe = next(ln for ln in tl["lanes"] if ln["role"] == "strobe")
    assert strobe["clips"] and all(c["kind"] == "hit" for c in strobe["clips"])
    assert "timelines" not in L.state() and L.state()["timeline"]["song"] == "s1"      # only the open one goes out

    L.tl_play("s1", at=2.0)                                   # the intro: dim, warm
    for _ in range(4):
        L.tick(0.025)                                         # the transport runs on the real clock
    intro = L.values[1]["dim"]
    drop = next(s for s in tl["analysis"]["sections"] if s["kind"] == "drop")
    L.tl_play("s1", at=drop["start"] + 4)
    for _ in range(4):
        L.tick(0.025)
    assert L.values[1]["dim"] > intro and L.values[1]["r"] > L.values[1]["b"]          # brighter on the drop, warm


def test_lights_added_after_analysis_join_their_role_lane_when_generating(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    song_audio(tmp_path / "s.wav")
    L.tl_audio("s1", str(tmp_path / "s.wav"))
    L.tl_analyse("s1")
    L.tl_generate("s1", "party")
    first = {ln["role"]: ln["id"] for ln in L.cfg["timelines"]["s1"]["lanes"]}
    L.patch_add("wash16", count=2, universe=1)                # the rig grows after the song was generated
    L.tl_lane("s1", None, {"name": "Mine", "role": "wash"})    # and the operator made a lane by hand
    L.tl_generate("s1", "party")
    lanes = L.cfg["timelines"]["s1"]["lanes"]
    assert all(ln["id"] == first[ln["role"]] for ln in lanes if ln["role"] in first and ln.get("generated"))   # ids kept
    mv = next(ln for ln in lanes if ln["role"] == "movers")
    assert mv["name"] == "Moving heads" and len(mv["fixtures"]) == 2 and mv["clips"] and mv["moves"]
    assert [ln["name"] for ln in lanes].count("Mine") == 1
    L.tl_generate("s1", "party")
    assert len(L.cfg["timelines"]["s1"]["lanes"]) == len(lanes)   # never added twice
    plan = L.cfg["timelines"]["s1"]["parsed"]["plan"]
    assert any(p[0] == "Moving heads" and p[1] == 2 for p in plan)


def test_hits_never_exceed_three_a_second(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    song_audio(tmp_path / "s.wav")
    L.tl_audio("s1", str(tmp_path / "s.wav"))
    L.tl_analyse("s1")
    tl = L.cfg["timelines"]["s1"]
    lane = tl["lanes"][0]["id"]
    for i in range(80):                                       # a hit every 0.125 s for 10 s
        L.tl_clip("s1", lane, {"kind": "hit", "start": 10 + i * 0.125, "end": 10.1 + i * 0.125, "colors": ["#ffffff"], "level": 1})
    L.tl_play("s1", at=10.0)
    p, t, on, was = L.player, 0.0, 0, False
    p.stamp = 0.0
    while t < 10:
        t += 0.025
        L.tick(0.025, t)
        now = L.values[1]["dim"] > 0.6
        on += now and not was
        was = now
    assert 25 <= on <= 31


def test_patch_planner_rolls_into_the_next_universe(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)                           # 8 RGB pars use 1..24 of universe 1
    L.patch_add("wash16", count=46, universe=1)              # 11 channels each: 44 fit in 25..508, 2 go on
    movers = [f for f in L.cfg["fixtures"] if f["profile"] == "wash16"]
    assert len(movers) == 46 and movers[43]["universe"] == 1 and movers[43]["address"] == 498
    assert (movers[44]["universe"], movers[44]["address"]) == (2, 1) and (movers[45]["universe"], movers[45]["address"]) == (2, 12)




def test_score_lands_on_every_beat_and_punches_on_kicks():
    from conductor.modules.lights.timeline import _event, write_score
    beats = [i * 0.5 for i in range(64)]                      # 120 bpm, 32 s
    kicks = [b for b in beats if b >= 16]                     # kicks only in the drop
    analysis = {"beats": beats, "energy": [0.5] * 200,
                "sections": [{"start": 0, "end": 16, "kind": "verse", "energy": 0.4},
                             {"start": 16, "end": 32, "kind": "drop", "energy": 1.0}],
                "stems": {"kick": {"hits": kicks}, "guitar": {"hits": [17.0, 19.0]}}}
    vibe = parse_vibe("party")
    lanes = write_score(analysis, [{"role": "wash", "clips": []}, {"role": "movers", "clips": []}], vibe)
    score = lanes[0]["score"]
    assert [e[0] for e in score] == beats                     # one event on every beat, on the beat's own time
    verse, drop = score[4], score[40]
    assert drop[2] > verse[2] * 2                             # a kick in the drop punches far harder
    assert score[0][1] == score[1][1] != score[2][1]          # the verse steps colour every 2 beats
    assert drop[1] != score[41][1]                            # the drop every beat
    assert _event(score, 16.2) == score[32] and _event(score, -1) is None
    mv = lanes[1]["moves"]
    assert mv[0] == [0, "band"] and [16, "crowd"] in mv            # on the band in the verse, out over the crowd on the drop
    assert [17.0, "air"] in mv and all(b[0] - a[0] >= 1.0 for a, b in zip(mv, mv[1:]))   # guitar hits, never faster than a head


def test_the_eq_spreads_the_sound_across_the_stage_low_to_high():
    from conductor.modules.lights.react import React, clean_eq
    from project_framework.kits.audio.live import LiveStems
    det, t = LiveStems(), np.arange(SR) / SR
    det.feed((0.5 * np.sin(2 * np.pi * 60 * t)).astype(np.float32))      # one second of bass alone
    assert det.eq[0] > 0.5 and det.eq[0] > 3 * det.eq[7]
    r = React()
    r.eq = [1.0] + [0.0] * 7
    vals = {i: {"dim": 0.5} for i in range(4)}
    r.apply_eq(clean_eq({"on": True, "amount": 1.0}, set()), 1.0, vals, [0, 1, 2, 3])
    assert vals[0]["dim"] > 0.5 and vals[3]["dim"] == 0.0            # bass lights the left, the right goes dark


def test_session_launches_wait_for_the_next_bar(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.patch_add("wash16", count=2, universe=1)
    g, look = L.cfg["groups"][0]["id"], L.cfg["cuelists"][0]["cues"][0]
    L.clock.beats = 1.5
    L.launch(g, look["id"])
    assert L.queued[0][0] == 4 and not L.session          # waits for the bar
    L.clock.beats = 4.01
    L._compose(0.02, 0.0)
    assert L.session == {g: look["id"]} and not L.queued
    L.launch(None, None)                                  # back to the arrangement, on the next bar
    L.clock.beats = 8.0
    L._compose(0.02, 0.0)
    assert L.session == {}


def test_automation_curves_are_cleaned_and_read_like_ableton():
    from conductor.modules.lights.timeline import auto_at, clean_auto
    pts = clean_auto([[4, 2, 0], [0, 0.5], ["x", 1], [2, 0.25, "hold"], [2, 0.75, "hold"], [99, 1, 5]], duration=10)
    assert pts == [[0.0, 0.5, 0.0], [2.0, 0.75, "hold"], [4.0, 1.0, 0.0], [10.0, 1.0, 1.0]]   # sorted, clamped, last drawn wins
    assert auto_at(pts, -1) == 0.5 and auto_at(pts, 1) == 0.625 and auto_at(pts, 3) == 0.75 and auto_at(pts, 20) == 1.0
    assert auto_at(clean_auto([[0, 0, -1], [1, 1]], 10), 0.5) < 0.2     # bent down: eases in, slow then fast
    assert auto_at(clean_auto([[0, 0, 1], [1, 1]], 10), 0.5) > 0.8      # bent up: eases out, fast then settles
    assert auto_at([], 3) is None


def test_lane_automation_shapes_the_lights_as_the_song_plays(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    song_audio(tmp_path / "s.wav")
    L.tl_audio("s1", str(tmp_path / "s.wav"))
    L.tl_analyse("s1")
    L.tl_generate("s1", "warm")
    tl = L.cfg["timelines"]["s1"]
    lane = next(ln for ln in tl["lanes"] if ln["role"] == "wash")
    fid = L._lane_fixtures(tl)[lane["id"]][0]
    at = next(x for x in tl["analysis"]["sections"] if x["kind"] == "drop")["start"] + 1.0     # the drop: lit up
    L.tl_play("s1", at=at)
    L.tick(0.025)
    before = L.values[fid]["dim"]
    assert before > 0.05
    L.tl_auto("s1", lane["id"], "dim", [[0, 0.0], [tl["analysis"]["duration"], 0.0]])   # pull the lane down to nothing
    L.tl_play("s1", at=at)
    L.tick(0.025)
    assert L.values[fid]["dim"] < before * 0.05
    L.tl_auto("s1", lane["id"], "dim", [])                # removed: back to the clips
    assert "dim" not in lane["auto"]
    import pytest
    with pytest.raises(ValueError):
        L.tl_auto("s1", lane["id"], "laser-beam", [[0, 1]])


def test_the_brief_reads_sections_shades_and_where_the_heads_go():
    v = parse_vibe("Rock show, deep red and white. Chorus in gold, dark verses, no blue, "
                   "blackout before the drop, beams into the air, silhouette, change colour every bar, at 80%")
    assert v["palette"][0] == "#8c1010" and "#fff3e6" in v["palette"]           # "deep red" is shaded
    assert v["sections"]["drop"] == ["#ffc44d"] and v["levels"]["verse"] == 0.55
    assert v["blackout"] and v["aim"] == "air" and v["front"] is None and v["step"] == 4 and v["energy"] == 0.8
    assert "#1e56ff" not in v["palette"]
    warm = parse_vibe("Worship: warm purples and blues, build slowly, big on the chorus")
    assert warm["palette"][:2] == ["#7a2cff", "#1e56ff"] and warm["levels"]["drop"] == 1.15 and warm["front"]


def test_each_head_is_aimed_at_its_target_from_where_it_hangs():
    import math
    from conductor.modules.lights.design import aim, aims, roles
    from project_framework.kits.dmx.profiles import BUILTIN

    def beam(pos, rot, pan, tilt):                           # the 3D view's head: Ry(rot1)·Rx(rot0) · Ry(yaw)·Rx(a) · (0,-1,0)
        yaw, a = (pan - 0.5) * 540 * math.pi / 180, -(tilt - 0.5) * 270 * math.pi / 180
        x, y, z = -math.sin(a) * math.sin(yaw), -math.cos(a), -math.sin(a) * math.cos(yaw)
        if rot:
            t0, t1 = rot[0] * math.pi / 180, rot[1] * math.pi / 180
            y, z = y * math.cos(t0) - z * math.sin(t0), y * math.sin(t0) + z * math.cos(t0)
            x, z = x * math.cos(t1) + z * math.sin(t1), -x * math.sin(t1) + z * math.cos(t1)
        return x, y, z

    for pos, rot, target in [([2, 6, -1], None, [0, 1.5, 0]), ([-3, 5.5, 2], [20, -30], [1, 1.2, 8]), ([0, 0.7, -3], [180, 0], [4, 12, 6])]:
        pan, tilt = aim(pos, rot, target)
        d = [t - p for t, p in zip(target, pos)]
        n = math.sqrt(sum(x * x for x in d))
        got = beam(pos, rot, pan, tilt)
        assert sum(g * x / n for g, x in zip(got, d)) > math.cos(math.radians(0.5))        # within half a degree

    st = {"width": 12, "depth": 8, "deck": 0.6, "objects": [
        {"type": "drums", "x": 0, "y": 0.6, "z": -2, "h": 1.2}, {"type": "mic", "x": 0.5, "y": 0.6, "z": 2.5, "h": 1.6}]}
    prof = {p["id"]: p for p in BUILTIN}
    fx = [{"id": 1, "profile": "wash16", "pos": [-3, 6, 1], "rot": None}, {"id": 2, "profile": "wash16", "pos": [3, 6, 1], "rot": None},
          {"id": 3, "profile": "ers", "pos": [0, 7, 9], "rot": [45, 0]}, {"id": 4, "profile": "cyc", "pos": [0, 0.6, -3.6], "rot": None},
          {"id": 5, "profile": "drgbw", "pos": [0, 6, -1], "rot": None}, {"id": 6, "profile": "strobe", "pos": [0, 6, 0], "rot": None},
          {"id": 7, "profile": "co2", "pos": [1, 0.6, 3], "rot": None}]
    assert roles(fx, prof, st) == {1: "movers", 2: "movers", 3: "front", 4: "floor", 5: "wash", 6: "strobe"}
    a = aims(fx, prof, st)
    assert set(a) == {1, 2} and a[1]["lead"] != a[2]["lead"]             # the same singer, a different angle from each side
    assert a[1]["lead"][0] < 0.5 < a[2]["lead"][0] or a[1]["lead"][0] > 0.5 > a[2]["lead"][0]
