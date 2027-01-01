"""The lighting console: packets, the patch and DMX encoding, cue lists and their merge, the
programmer, record, chases and the sequencer on the beat, tap tempo, the 3-flashes-a-second cap,
song following, outputs and upgrading an old show file."""
import json
import socket
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402
from conductor.model.show import Show  # noqa: E402
from project_framework.kits.dmx import outputs, packets as dmx  # noqa: E402
from conductor.modules.lights.console import Lights, section_kind  # noqa: E402
from conductor.modules.lights.fx import Clock, Sequencer  # noqa: E402
from project_framework.kits.dmx.profiles import BUILTIN  # noqa: E402
from project_framework.kits.dmx.rig import clashes, encode  # noqa: E402

P = {p["id"]: p for p in BUILTIN}


def make(tmp_path, monkeypatch, old=None):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    if old is not None:
        (tmp_path / "lighting.json").write_text(json.dumps(old))
    L = Lights(Show())
    L.set("reactive", 0)
    return L


def run(L, seconds, step=0.025):
    t = 1000.0
    for _ in range(int(seconds / step)):
        t += step
        L.tick(step, t)
    return L


# ---- packets ------------------------------------------------------------------------------------
def test_artnet_packet_layout():
    p = dmx.artnet_packet(3, bytes([10, 20, 30]), seq=7)
    assert p[:8] == b"Art-Net\0" and p[8:10] == b"\x00\x50" and p[10:12] == b"\x00\x0e"
    assert p[12] == 7 and p[14:16] == b"\x03\x00"
    assert p[16:18] == b"\x00\x04" and p[18:] == bytes([10, 20, 30, 0])     # padded to even length


def test_sacn_packet_layout_and_priority():
    p = dmx.sacn_packet(5, bytes([1, 2, 3]), seq=9, cid=b"c" * 16, priority=150)
    assert len(p) == 638 and p[4:16] == b"ASC-E1.17\0\0\0"
    assert p[16:18] == b"\x72\x6e" and p[38:40] == b"\x72\x58" and p[115:117] == b"\x72\x0b"
    assert p[108] == 150 and p[111] == 9 and p[113:115] == b"\x00\x05"
    assert p[125] == 0 and p[126:129] == bytes([1, 2, 3])                   # start code, then channels


def test_enttec_and_artpoll_packets():
    e = dmx.enttec_packet(bytes([255, 7]))
    assert e[:4] == bytes([0x7E, 6, 0x01, 0x02]) and e[4] == 0 and e[5:7] == bytes([255, 7]) and e[-1] == 0xE7 and len(e) == 518
    reply = b"Art-Net\0" + b"\x00\x21" + bytes([192, 168, 1, 50]) + bytes(12) + b"Node 1".ljust(18, b"\0") + b"Stage node".ljust(64, b"\0")
    assert dmx.parse_artpoll_reply(reply) == {"ip": "192.168.1.50", "name": "Node 1", "long": "Stage node",
                                             "ports": [], "mac": ""}
    assert dmx.parse_artpoll_reply(dmx.artpoll_packet()) is None


def test_section_kinds():
    assert [section_kind(n) for n in ("Verse 2", "CHORUS", "Bridge", "Pre-Chorus", "Intro", "")] == \
        ["verse", "chorus", "bridge", "verse", "other", "other"]


# ---- the patch and encoding ------------------------------------------------------------------------
def test_encoding_follows_each_profile():
    red = {"dim": 1.0, "r": 1.0, "g": 0.0, "b": 0.0}
    assert encode({}, P["rgb"], {**red, "dim": 0.5}) == bytes([128, 0, 0])           # no dimmer: colour is dimmed
    assert encode({}, P["drgb"], {**red, "dim": 0.5}) == bytes([128, 255, 0, 0])     # dimmer channel + full colour
    assert encode({}, P["rgbw"], {"dim": 1, "r": 1, "g": 1, "b": 1}) == bytes([0, 0, 0, 255])   # white from the white LED
    wash = encode({}, P["wash16"], {"dim": 1, "r": 1, "g": 1, "b": 0, "pan": 0.5, "tilt": 1.0})
    assert wash[0:4] == bytes([128, 0, 255, 255]) and wash[6] == 255                 # 16-bit pan/tilt, shutter open
    assert encode({"invert_pan": True}, P["mover"], {"dim": 1, "pan": 0.25})[0] == 191
    assert encode({}, P["dimmer"], {"dim": 0.25}) == bytes([64])


def test_patching_finds_free_addresses_and_spots_clashes(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)                         # a new show: 8 RGB pars at 1..24
    L.patch_add("wash16", count=2, universe=1)
    movers = [f for f in L.cfg["fixtures"] if f["profile"] == "wash16"]
    assert [f["address"] for f in movers] == [25, 36]
    assert L.cfg["groups"][-1]["fixtures"] == [f["id"] for f in movers]
    assert clashes(L.cfg["fixtures"], L.profiles()) == []
    L.fixture_set(movers[1]["id"], {"address": 30})
    assert set(clashes(L.cfg["fixtures"], L.profiles())) == {m["id"] for m in movers}


# ---- cue lists, programmer, record --------------------------------------------------------------
def test_cue_fades_in_and_reaches_the_dmx(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.go("looks", "Red")
    run(L, 0.3)
    mid = L.dmx(1)[0]
    run(L, 2.0)
    d = L.dmx(1)
    assert 0 < mid < d[0] and d[0] > 200 and d[2] < 40                   # fixture 1 faded up to red
    assert d[3] > 200 and not any(d[24:])                                # fixture 2 at 4..6, nothing after 24


def test_lists_merge_intensity_highest_and_colour_latest(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.list_new("Specials")
    sp = L.cfg["cuelists"][1]["id"]
    L.prog([1], {"dim": 0.3, "hex": "#0000ff"})
    L.record(sp, "Blue low")
    L.prog_clear()
    L.go("looks", "Red")
    run(L, 2)
    L.go(sp, "Blue low")
    run(L, 2)
    v = L.values[1]
    assert v["dim"] > 0.85 and v["b"] > 0.95 and v["r"] < 0.05           # Red's intensity (higher), Blue's colour (newer)
    L.list_set(sp, {"fader": 0.0})
    L.release("looks")
    run(L, 2)
    assert L.values[1]["dim"] < 0.01                                      # Specials' fader is down


def test_programmer_wins_until_cleared_and_record_stores_the_stage(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.go("looks", "Cool")
    run(L, 2)
    L.prog([2, 3], {"dim": 1.0, "hex": "#00ff00"})
    run(L, 0.1)
    assert L.values[2]["g"] == 1.0 and L.values[2]["r"] == 0.0 and L.values[2]["dim"] == 1.0
    L.record("looks", "Green 2-3")
    cue = L.cfg["cuelists"][0]["cues"][-1]
    assert cue["name"] == "Green 2-3" and cue["values"]["2"]["g"] == 1.0 and "1" in cue["values"]   # the whole stage
    L.prog_clear()
    run(L, 0.1)
    assert L.values[2]["g"] < 1.0                                          # back to Cool


def test_follow_and_chase_step_on_their_own(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.list_new("Chase")
    lid = L.cfg["cuelists"][1]["id"]
    for i in range(3):
        L.prog([1], {"dim": 1.0}); L.record(lid, f"Step {i}"); L.prog_clear()
    L.set_tempo("manual", 120)                                             # 2 beats a second
    L.list_set(lid, {"chase": {"on": True, "beats": 1}})
    L.go(lid, "Step 0")
    run(L, 1.6)                                                            # ~3 beats
    assert L.pb[lid].index == 0                                            # 3 steps later, round again
    L.list_set(lid, {"chase": {"on": False}})
    L.cue_set(lid, L.cfg["cuelists"][1]["cues"][0]["id"], {"follow": 0.5, "fade": 0})
    L.go(lid, "Step 0")
    run(L, 0.7)
    assert L.pb[lid].index == 1


# ---- beat, effects, safety ----------------------------------------------------------------------------
def test_tap_tempo_sets_the_bpm_and_lands_on_the_beat():
    cfg = {"source": "manual", "bpm": 120.0}
    c = Clock(cfg)
    c.beats = 3.4
    for t in (10.0, 10.5, 11.0, 11.5):
        c.tap(t)
    assert cfg["bpm"] == 120.0 and cfg["source"] == "tap" and c.beats == 3.0
    for t in (20.0, 20.4, 20.8):
        c.tap(t)
    assert cfg["bpm"] == 150.0
    assert Clock({"source": "manual", "bpm": 90}).bpm() == 90


def test_sequencer_flashes_never_exceed_three_a_second():
    cfg = {"on": True, "steps": 16, "per_beat": 4, "tracks": [{"name": "Kick", "fixtures": [1], "action": "flash", "color": "", "level": 1.0, "steps": [1] * 16}]}
    seq, hits, last = Sequencer(), 0, None
    for i in range(400):                                                   # 10 s at 180 bpm, a step every 1/12 s
        t = i * 0.025
        vals = {1: {"dim": 0.0, "r": 1, "g": 1, "b": 1}}
        seq.apply(cfg, vals, beats=t * 3, now=t)
        if seq.last_hit.get(0) != last:
            hits, last = hits + 1, seq.last_hit.get(0)
    assert 25 <= hits <= 31


def test_strobe_effect_never_beats_three_a_second(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set_tempo("manual", 240)
    L.prog(list(range(1, 9)), {"dim": 1.0})
    L.prog_fx_add({"type": "strobe", "fixtures": [1], "rate": 8, "size": 1})
    on, was, t = 0, False, 1000.0
    for _ in range(400):                                                   # 10 s
        t += 0.025
        L.tick(0.025, t)
        now = L.values[1]["dim"] > 0.5
        on += now and not was
        was = now
    assert 25 <= on <= 31


def drum_loop(seconds, every):
    """Noise bursts (a snare) every `every` seconds, as 93 ms blocks at 22.05 kHz."""
    sr, rng = 22050, np.random.default_rng(1)
    y = np.zeros(int(seconds * sr), dtype=np.float32)
    for t in np.arange(0.2, seconds, every):
        n = int(0.08 * sr)
        i = int(t * sr)
        seg = y[i:i + n]
        seg += (0.6 * rng.standard_normal(n) * np.exp(-np.arange(n) / sr * 30))[:len(seg)]
    return [y[i:i + 2048] for i in range(0, len(y), 2048)]


def test_snare_flashes_are_capped_at_three_a_second(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set("reactive", 1.0)
    L.go("looks", "Blackout")
    run(L, 2)
    t, flashes, was = 1000.0, 0, False
    for block in drum_loop(10, 0.125):                        # a snare every 1/8 s: 8 a second
        t += 2048 / 22050
        L.hear(block, now=t)
        for _ in range(4):
            L.tick(2048 / 22050 / 4, t)
            on = L.values[1]["dim"] > 0.2
            flashes += on and not was
            was = on
    assert 20 <= flashes <= 31                                 # at most 3 a second, not 8


def test_each_part_reacts_its_own_way_and_can_be_muted(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set("reactive", 1.0)
    L.go("looks", "Bright")
    run(L, 2)
    now = 2000.0
    L.react.heard = now
    L.react.level["bass"] = 0.0                                # quiet bass: breathe pulls the level down
    L.tick(0.025, now)
    quiet = L.values[1]["dim"]
    L.react.level["bass"] = 1.0
    L.tick(0.025, now)
    assert L.values[1]["dim"] > quiet
    before = [tuple(L.values[i][k] for k in "rgb") for i in range(1, 9)]
    L.react.hit("guitar", L.cfg["react"]["guitar"], now)       # a riff: the colours move one fixture along
    L.tick(0.025, now)
    after = [tuple(L.values[i][k] for k in "rgb") for i in range(1, 9)]
    assert after[0] == before[1] and after[-1] == before[0]
    L.set("react", {"part": "guitar", "on": False})            # muted: nothing moves
    L.react.hit("guitar", L.cfg["react"]["guitar"], now)
    L.tick(0.025, now)
    assert [tuple(L.values[i][k] for k in "rgb") for i in range(1, 9)] == before
    L.set("reactive", 0.0)                                      # Chill all the way: no reaction at all
    L.react.level["bass"] = 0.0
    L.tick(0.025, now)
    assert abs(L.values[1]["dim"] - 1.0) < 0.01


def test_blackout_master_and_flash(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.go("looks", "Bright")
    run(L, 2)
    L.set("master", 0.5)
    run(L, 0.1)
    assert 0.45 < L.values[1]["dim"] < 0.55
    L.set("blackout", True)
    run(L, 0.1)
    assert not any(L.dmx(1))
    L.set("blackout", False)
    L.go("looks", "Blackout")
    run(L, 2)
    L.set("flash", True)
    run(L, 0.05)
    assert L.values[1]["dim"] > 0.3                                       # flash lifts even a dark stage


# ---- the song ---------------------------------------------------------------------------------------
def test_follows_sections_per_song(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.on_section("Chorus")
    assert L.state()["look"] == "Bright" and L.hit == 0.6                      # the chorus lifts
    L.set("song_map", {"song": "s2", "kind": "chorus", "look": "Red"})
    L.on_section("Chorus", "s2")
    assert L.state()["look"] == "Red"
    L.set("follow", False)
    L.on_section("Verse 1")
    assert L.state()["look"] == "Red"


# ---- outputs and old shows ---------------------------------------------------------------------------
def test_each_universe_goes_to_its_own_output(tmp_path, monkeypatch):
    rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    rx.bind(("127.0.0.1", 0))
    rx.settimeout(2)
    monkeypatch.setattr(outputs, "ARTNET_PORT", rx.getsockname()[1])
    L = make(tmp_path, monkeypatch)
    L.patch_add("dimmer", count=1, universe=2)
    L.output_set(2, {"protocol": "artnet", "host": "127.0.0.1", "address": 7})
    L.prog([9], {"dim": 1.0})                     # a new fixture is in no cue yet: light it by hand
    run(L, 0.1)
    L.send()
    pkt = rx.recv(1024)
    assert pkt[:8] == b"Art-Net\0" and pkt[14:16] == b"\x07\x00" and pkt[18] > 200 and len(pkt) == 18 + 512
    assert L.state()["status"] == {"2": ""}


def test_old_show_file_is_upgraded(tmp_path, monkeypatch):
    old = {"groups": [{"name": "Front", "count": 2, "start": 5, "type": "drgb", "universe": 0},
                      {"name": "Movers", "count": 2, "start": 1, "type": "mover", "universe": 1}],
           "looks": [{"name": "Lift", "colors": ["#ff0000"], "level": 0.5, "fx": "chase", "speed": 2}],
           "output": {"protocol": "artnet", "host": "10.0.0.5", "universe": 3}, "master": 0.5, "map": {"chorus": "Lift"}}
    L = make(tmp_path, monkeypatch, old)
    f = L.cfg["fixtures"]
    assert [(x["profile"], x["universe"], x["address"]) for x in f] == [("drgb", 1, 5), ("drgb", 1, 9), ("mover", 2, 1), ("mover", 2, 7)]
    assert [g["name"] for g in L.cfg["groups"]] == ["Front", "Movers"]
    cue = L.cfg["cuelists"][0]["cues"][0]
    assert cue["name"] == "Lift" and cue["values"]["1"]["dim"] == 0.5 and cue["fx"][0]["type"] == "chase"
    assert L.cfg["outputs"]["1"]["address"] == 3 and L.cfg["outputs"]["2"]["address"] == 4 and L.cfg["outputs"]["2"]["host"] == "10.0.0.5"
    assert L.cfg["master"] == 0.5 and L.cfg["map"]["chorus"] == "Lift" and json.loads((tmp_path / "lighting.json").read_text())["version"] == 2
    assert json.loads((tmp_path / "lighting.v1.json").read_text()) == old             # the old file is kept


def test_lights_found_over_rdm_are_matched_to_the_patch_and_adopted(tmp_path, monkeypatch):
    from project_framework.kits.dmx.rig import match_found
    found = [{"uid": "1234:00000001", "node": "10.0.0.5", "universe": 1, "address": 1, "footprint": 11, "category": 0x0102,
              "manufacturer": "Acme", "model": "Spot 300", "label": "", "personality": [1, 2]},
             {"uid": "1234:00000002", "node": "10.0.0.5", "universe": 1, "address": 100, "footprint": 4, "category": 0x0101,
              "manufacturer": "Acme", "model": "Par", "label": "SL par", "personality": [1, 1]}]
    from project_framework.kits.dmx.profiles import BUILTIN
    prof = {p["id"]: p for p in BUILTIN}
    fixtures = [{"id": 1, "universe": 1, "address": 1, "profile": "wash16"}]
    m = match_found(found, fixtures, prof)
    assert m[0]["state"] == "ok" and m[0]["fixture"] == 1
    assert m[1]["state"] == "new" and prof[m[1]["profile"]]["kind"] == "par" and len(prof[m[1]["profile"]]["channels"]) == 4

    L = make(tmp_path, monkeypatch)
    L.fixtures_delete([f["id"] for f in L.cfg["fixtures"]])
    L.output_delete(1)
    L.nodes, L.rdm = [{"ip": "10.0.0.5", "ports": [0]}], found
    L.adopt(["1234:00000001", "1234:00000002"])
    assert [(f["universe"], f["address"], f["name"], f["rdm"]) for f in L.cfg["fixtures"]] == [(1, 1, "Spot 300 1", "1234:00000001"), (1, 100, "SL par 1", "1234:00000002")]
    assert L.cfg["outputs"]["1"]["protocol"] == "artnet" and L.cfg["outputs"]["1"]["host"] == "10.0.0.5"
    assert [d["state"] for d in L.state()["found"]] == ["ok", "ok"]


def test_a_head_with_more_travel_gets_the_same_real_angle():
    from project_framework.kits.dmx.profiles import clean_profile
    from project_framework.kits.dmx.rig import encode
    p = clean_profile({"name": "Big head", "channels": [{"attr": "pan", "fine": True}, {"attr": "pan", "fine": True}, {"attr": "tilt"}], "pan_deg": 630, "tilt_deg": 265})
    p["channels"][1]["fine"] = True
    p["channels"][0]["fine"] = False
    out = encode({}, p, {"pan": 0.5 + 90 / 540, "tilt": 0.5})             # 90° to the right in the app's frame
    pan = (out[0] << 8 | out[1]) / 65535
    assert abs((pan - 0.5) * 630 - 90) < 0.05 and out[2] == 128          # still 90° on a 630° head; tilt centred


def test_the_pre_show_check_finds_what_would_go_wrong(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.output_delete(1)
    L.set("master", 0.3)
    text = " ".join(c[1] for c in L.checks())
    assert "sends nowhere" in text and "Master is at 30%" in text and "front light" in text
    L.set("offset", 900)
    assert L.cfg["offset"] == 500 and abs(L.lit_at(0) - L.player.position(0) - 0.5) < 1e-9
