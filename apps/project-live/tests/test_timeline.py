"""Song timelines: the vibe, the analysis, generated lanes, playback (on its own and with the band),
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
from conductor.modules.lights.timeline import Player, beat_at, parse_vibe  # noqa: E402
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


def make(tmp_path, monkeypatch, heard=lambda: None):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    L = Lights(Show(), position=heard)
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


def test_timeline_locks_to_the_band(tmp_path, monkeypatch):
    heard = {"v": None}
    L = make(tmp_path, monkeypatch, heard=lambda: heard["v"])
    song_audio(tmp_path / "s.wav")
    L.tl_audio("s1", str(tmp_path / "s.wav"))
    L.tl_analyse("s1")
    heard["v"] = ("s1", 30.0)
    L.tick(0.025, 500.0)
    assert L.player.playing and L.player.by == "band" and abs(L.player.position(500.0) - 30.0) < 0.01
    beats = L.cfg["timelines"]["s1"]["analysis"]["beats"]
    assert abs(L.clock.beats - beat_at(30.0, beats)) < 0.01                             # effects on the song's beat
    heard["v"] = None
    L.tick(0.025, 500.1)
    assert not L.player.playing                                                        # the AI lost it: stop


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


def test_player_follow_eases_small_drift():
    p = Player()
    p.follow("s", 10.0, now=0.0)
    p.follow("s", 10.3, now=0.0)                               # small drift: eased, not jumped
    assert 10.0 < p.position(0.0) < 10.1
    p.follow("s", 20.0, now=0.0)                               # a jump: snap
    assert p.position(0.0) == 20.0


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
    assert lanes[1]["moves"] and lanes[1]["moves"][0][0] == 16.0      # moving heads change on the drop's bars and guitar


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
