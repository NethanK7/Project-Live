"""Show state, playlists, layers, timers, media, import and OSC, without any UI."""
import socket
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402
from conductor.modules.remote.osc import OscServer, message, parse, to_command  # noqa: E402
from conductor.model.show import Show  # noqa: E402


@pytest.fixture
def show(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    sent = []
    s = Show(sent.append)
    s.sent = sent
    return s


def test_slides_preview_take_and_layers(show):
    sid = "amazing-grace"
    show.go(sid, 0)
    assert show.snapshot()["output"]["text"].startswith("Amazing grace")
    assert show.preview == {"song": sid, "slide": 1, "by": "next"}
    show.take()
    assert show.live["slide"] == 1
    show.clear("slide")
    o = show.snapshot()["output"]
    assert o["hidden"] and o["index"] == 1               # text hidden, position kept
    show.step(1)
    assert show.live["slide"] == 2 and not show.slide_hidden
    show.set_prop("logo", True)
    show.set_message(True, "Welcome")
    assert show.snapshot()["output"]["message"] == "Welcome" and show.props["logo"]
    show.clear("all")
    o = show.snapshot()["output"]
    assert o["hidden"] and not o["logo"] and not o["message"]


def test_assist_mode_suggests_and_auto_mode_goes(show):
    show.set_mode("assist")
    show.ai_slide("amazing-grace", 3)
    assert show.preview["by"] == "ai" and show.live["song"] is None
    show.take()
    assert show.live == {"song": "amazing-grace", "slide": 3}
    show.set_mode("auto")
    show.ai_slide("amazing-grace", 5)
    assert show.live["slide"] == 5


def test_arrangement_and_cues_cleared_when_order_changes(show):
    sid = show.save_song(None, "Test", "", "[Verse 1]\na\n\nb\n[Chorus]\nc")
    assert len(songlib.flat(show.songs[sid])) == 3
    show.songs[sid]["cues"] = [{"slide": 0, "t": 1.0}]
    show.save_song(sid, "Test", "", "[Verse 1]\na\n\nb\n[Chorus]\nc", arrangement=["Chorus", "Verse 1", "Chorus"])
    assert [s["text"] for s in songlib.flat(show.songs[sid])] == ["c", "a", "b", "c"]
    assert show.songs[sid]["cues"] == []


def test_playlists(show):
    p = show.active_playlist()["id"]
    show.playlist_items(p, [{"type": "song", "id": "holy-holy-holy"}, {"type": "header", "text": "Sermon"},
                            {"type": "song", "id": "missing"}])
    assert show.setlist == ["holy-holy-holy"]
    show.playlist_new("Youth")
    assert show.setlist == [] and len(show.playlists["lists"]) == 2
    show.playlist_activate(p)
    show.delete_song("holy-holy-holy")
    assert show.setlist == []
    assert Show().playlists["active"] == p               # saved to disk


def test_timers(show):
    show.timer_add("Walk-in", 120)
    t = show.timers[-1]
    show.timer_cmd(t["id"], "start")
    assert t["running"] and 119 < t["ends_at"] - time.time() <= 120
    show.timer_cmd(t["id"], "pause")
    assert not t["running"] and 119 < t["left"] <= 120
    show.set_prop("timer", t["id"])
    assert show.snapshot()["output"]["timer"]["name"] == "Walk-in"
    show.timer_delete(t["id"])
    assert show.props["timer"] is None


def test_media_and_background(show, tmp_path):
    img = tmp_path / "bg.png"
    img.write_bytes(b"\x89PNG fake")
    show.media_add([str(img), str(tmp_path / "notes.txt")])
    assert len(show.media) == 1 and show.media[0]["kind"] == "image"
    mid = show.media[0]["id"]
    show.set_theme("bg", f"media:{mid}")
    assert show.snapshot()["output"]["bg"] == {"type": "media", "id": mid, "kind": "image"}
    show.play_media(mid)
    assert show.snapshot()["output"]["media"]["id"] == mid
    show.media_remove(mid)
    o = show.snapshot()["output"]
    assert o["media"] is None and o["bg"]["name"] == "aurora"
    show.set_theme("font", "comic-sans")                 # invalid values are ignored
    assert show.theme["font"] == "system"


def test_import_text_and_openlyrics(show, tmp_path):
    (tmp_path / "Song One.txt").write_text("[Verse]\nhello there\n\n[Chorus]\nla la")
    (tmp_path / "two.xml").write_text('<?xml version="1.0"?><song xmlns="http://openlyrics.info/namespace/2009/song">'
                                      '<properties><titles><title>Song Two</title></titles></properties><lyrics>'
                                      '<verse name="c"><lines>one<br/>two</lines></verse></lyrics></song>')
    (tmp_path / "bad.xml").write_text("<not xml")
    ids = show.import_songs([str(tmp_path / n) for n in ("Song One.txt", "two.xml", "bad.xml")])
    assert [show.songs[i]["title"] for i in ids] == ["Song One", "Song Two"]
    assert songlib.flat(show.songs[ids[1]]) == [{"section": "Chorus", "text": "one\ntwo"}]


def test_osc_parse_and_mapping(show):
    assert parse(message("/pl/slide", 3)) == ("/pl/slide", [3])
    assert to_command("/pl/next", [], show) == {"type": "step", "delta": 1}
    assert to_command("/pl/clear/media", [], show) == {"type": "clear", "layer": "media"}
    assert to_command("/pl/look/Warm", [], show) == {"type": "light_look", "name": "Warm"}
    assert to_command("/other/thing", [], show) is None
    show.go("amazing-grace", 0)
    assert to_command("/pl/slide", [4], show) == {"type": "go", "song": "amazing-grace", "slide": 3}


def test_osc_over_udp(show):
    got = []
    srv = OscServer(show, got.append)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    srv.apply(True, port)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as tx:
            tx.sendto(message("/pl/take"), ("127.0.0.1", port))
        for _ in range(40):
            if got:
                break
            time.sleep(0.05)
        assert got == [{"type": "take"}]
    finally:
        srv.stop()


def test_clear_all_and_stage_message(tmp_path, monkeypatch):
    from conductor.model import songs
    from conductor.model.show import Show

    monkeypatch.setattr(songs, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songs, "REF_DIR", tmp_path / "refs")
    show = Show()
    show.go("amazing-grace", 0)
    show.set_prop("logo", True)
    show.set_message(on=True, text="Welcome")
    show.set_message(on=True, text="Stage note", stage=True)
    assert show.stage_message["on"] is True

    show.clear("all")
    assert show.slide_hidden is True
    assert show.props["logo"] is False
    assert show.message["on"] is False
