import socket
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402
from conductor.modules.lights.console import Lights, artnet_packet, sacn_packet, section_kind  # noqa: E402
from conductor.model.show import Show  # noqa: E402


def make(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    return Lights(Show())


def test_artnet_packet_layout():
    p = artnet_packet(3, bytes([10, 20, 30]), seq=7)
    assert p[:8] == b"Art-Net\0" and p[8:10] == b"\x00\x50" and p[10:12] == b"\x00\x0e"
    assert p[12] == 7 and p[14:16] == b"\x03\x00"
    assert p[16:18] == b"\x00\x04" and p[18:] == bytes([10, 20, 30, 0])     # padded to even length


def test_sacn_packet_layout():
    p = sacn_packet(5, bytes([1, 2, 3]), seq=9, cid=b"c" * 16)
    assert len(p) == 638 and p[4:16] == b"ASC-E1.17\0\0\0"
    assert p[16:18] == b"\x72\x6e" and p[38:40] == b"\x72\x58" and p[115:117] == b"\x72\x0b"
    assert p[111] == 9 and p[113:115] == b"\x00\x05"
    assert p[125] == 0 and p[126:129] == bytes([1, 2, 3])                   # start code, then channels


def test_section_kinds():
    assert [section_kind(n) for n in ("Verse 2", "CHORUS", "Bridge", "Pre-Chorus", "Intro", "")] == \
        ["verse", "chorus", "bridge", "verse", "other", "other"]


def test_fade_reaches_look_and_dmx_addresses(tmp_path, monkeypatch):
    lights = make(tmp_path, monkeypatch)
    lights.set("rig", {"count": 2, "start": 10, "type": "drgb"})
    lights.set("reactive", 0)
    lights.set_look("Red")
    for _ in range(100):
        lights.tick(0.05)
    assert np.allclose(lights.cur, lights.target)
    d = lights.dmx()
    assert d[9] == 255 and d[10] > 200 and d[12] < 60       # fixture 1: dimmer, red high, blue low
    assert d[13] == 255 and d[14] > 200                     # fixture 2 starts 4 channels later
    assert not any(d[:9]) and not any(d[17:])


def test_follows_sections_and_music(tmp_path, monkeypatch):
    lights = make(tmp_path, monkeypatch)
    lights.on_section("Chorus")
    assert lights.look == "Bright"
    lights.set("follow", False)
    lights.on_section("Verse 1")
    assert lights.look == "Bright"
    for _ in range(100):
        lights.tick(0.05)
    lights.set("reactive", 1.0)
    for _ in range(30):
        lights.feed(0.0005)                                  # near silence
    quiet = lights.tick(0.02).sum()
    lights.last_flash = 0.0                                  # the ticks above were 5 s of show time
    lights.feed(0.3)                                         # a loud hit
    assert lights.tick(0.02).sum() > quiet * 2


def test_artnet_is_really_sent(tmp_path, monkeypatch):
    rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    rx.bind(("127.0.0.1", 0))
    rx.settimeout(2)
    lights = make(tmp_path, monkeypatch)
    lights.ports["artnet"] = rx.getsockname()[1]
    lights.set("output", {"protocol": "artnet", "host": "127.0.0.1", "universe": 1})
    lights.tick(0.1)
    lights.send()
    pkt = rx.recv(1024)
    assert pkt[:8] == b"Art-Net\0" and len(pkt) == 18 + 512 and lights.sent == 1


def test_flashes_are_capped_at_three_a_second(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    flashes = 0
    for i in range(110):                       # 10 s of a hit on every audio block (~11 a second)
        L.pulse = 0.0
        L.avg = 0.01
        monkeypatch.setattr("conductor.modules.lights.console.time.monotonic", lambda i=i: 100 + i / 11)
        L.feed(0.5)
        flashes += L.pulse == 1.0
    assert 25 <= flashes <= 31                 # 3 a second, never the 11 a second the music asks for


def test_custom_look_effects_and_rename(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set("map", {"kind": "chorus", "look": "Bright"})
    L.set("look_save", {"name": "Lift", "colors": ["#ff0000", "#0000ff", "bad"], "level": 2, "fx": "chase", "speed": 1})
    look = L._find("Lift")
    assert look["colors"] == ["#ff0000", "#0000ff"] and look["level"] == 1.0 and look["fx"] == "chase"
    L.set("look_save", {"was": "Bright", "name": "Big", "colors": ["#ffffff"], "level": 1})
    assert L.cfg["map"]["chorus"] == "Big" and not L._find("Bright")          # sections follow a rename
    L.set("reactive", 0)
    L.set_look("Lift")
    frames = []
    for _ in range(80):
        frames.append(L.tick(0.05).sum(axis=1))
    frames = np.array(frames[40:])
    assert frames.std(axis=0).mean() > 0.05                                   # the chase moves
    assert frames.argmax(axis=1).tolist() != [frames[0].argmax()] * len(frames)
    L.set("look_delete", "Lift")
    assert L.look != "Lift" and not L._find("Lift")


def test_strobe_never_beats_three_a_second(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set("reactive", 0)
    L.set("look_save", {"name": "S", "colors": ["#ffffff"], "level": 1, "fx": "strobe", "speed": 4})
    L.tempo = lambda: 200
    L.set_look("S")
    t = [100.0]
    monkeypatch.setattr("conductor.modules.lights.console.time.monotonic", lambda: t[0])
    on, was = 0, False
    for _ in range(1000):                        # 10 s at 100 frames a second
        t[0] += 0.01
        lit = L.tick(0.01).max() > 0.5
        on += lit and not was
        was = lit
    assert on <= 31


def test_groups_universes_movers_blackout_and_song_map(tmp_path, monkeypatch):
    L = make(tmp_path, monkeypatch)
    L.set("groups", [{"name": "Wash", "type": "rgbw", "count": 2, "start": 1},
                     {"name": "Movers", "type": "mover", "count": 2, "start": 1, "universe": 1},
                     {"name": "Bad", "type": "laser", "count": 999, "start": 9999}])
    assert L.n == 2 + 2 + 128 and L.cfg["groups"][2]["type"] == "rgb" and L.cfg["groups"][2]["start"] == 512 - 128 * 3 + 1
    assert L.universes() == [0, 1]
    L.set("reactive", 0)
    L.set("look_save", {"name": "W", "colors": ["#ffffff"], "level": 1, "pos": [1, 0]})
    L.set_look("W")
    for _ in range(100):
        L.tick(0.05)
    u0, u1 = L.dmx(0), L.dmx(1)
    assert u0[3] == 255 and u0[0] == 0                                         # white goes to the W channel
    assert u1[0] > 240 and u1[1] < 15 and u1[2] == 255 and u1[3] == 255        # pan right, tilt up, lamp on
    L.set("blackout", True)
    assert L.tick(0.05).max() == 0 and not any(L.dmx(0))
    L.set("blackout", False)
    L.set("song_map", {"song": "s1", "kind": "chorus", "look": "Red"})
    L.on_section("Chorus", "s1")
    assert L.look == "Red"
    L.on_section("Chorus", "s2")
    assert L.look == L.cfg["map"]["chorus"]
    L.set("song_map", {"song": "s1", "kind": "chorus", "look": None})
    assert L.cfg["song_map"] == {}


def test_old_settings_file_is_upgraded(tmp_path, monkeypatch):
    import json
    (tmp_path / "lighting.json").write_text(json.dumps({"rig": {"count": 3, "start": 5, "type": "drgb"}, "master": 0.5}))
    L = make(tmp_path, monkeypatch)
    assert L.cfg["groups"][0]["count"] == 3 and L.cfg["groups"][0]["start"] == 5 and L.n == 3 and L.cfg["master"] == 0.5
