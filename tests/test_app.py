"""The controller: commands are routed to their module, and optional modules can be turned off."""
import asyncio
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core import songs as songlib  # noqa: E402
from core.app import App  # noqa: E402


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setenv("PL_NO_MONITOR", "1")
    sent = []
    return App(sent.append)


def run(app, cmd):
    asyncio.run(app.dispatch(cmd))


def test_every_command_has_exactly_one_owner(app):
    owners = {t: m.id for t, (m, _) in app.routes.items() if m}
    assert owners["go"] == "lyrics" and owners["media_play"] == "media" and owners["input_select"] == "sound"
    assert owners["listen_start"] == "ai" and owners["light_set"] == "lights" and owners["osc"] == "remote"
    with pytest.raises(ValueError, match="Unknown command"):
        run(app, {"type": "nope"})


def test_turning_lights_off_refuses_its_commands_and_is_remembered(app, tmp_path):
    lights = app.module["lights"]
    lights.start()
    run(app, {"type": "light_look", "name": "Warm"})
    assert lights.console.look == "Warm"
    run(app, {"type": "module", "id": "lights", "on": False})
    assert not app.enabled("lights") and app.show.on_section is None
    with pytest.raises(ValueError, match="turned off"):
        run(app, {"type": "light_look", "name": "Cool"})
    assert {"id": "lights", "title": "Lights", "optional": True, "on": False} in app.show.snapshot()["modules"]

    again = App(lambda m: None)                          # a restart keeps it off
    assert not again.enabled("lights")
    run(again, {"type": "module", "id": "lights", "on": True})
    assert again.enabled("lights") and again.show.on_section is not None
    again.module["lights"].stop()


def test_core_modules_cannot_be_turned_off(app):
    with pytest.raises(ValueError, match="cannot be turned off"):
        run(app, {"type": "module", "id": "lyrics", "on": False})
    run(app, {"type": "go", "song": "amazing-grace", "slide": 0})
    assert app.show.live["slide"] == 0
