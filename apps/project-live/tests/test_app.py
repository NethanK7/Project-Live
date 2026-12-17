"""The framework and the Conductor app: commands are routed to their module by name, arguments are
checked, events reach modules that are on, and optional modules can be turned off."""
import asyncio
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.app import Conductor  # noqa: E402
from project_framework import App, Events, Module, command, on  # noqa: E402
from conductor.model import songs as songlib  # noqa: E402


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setenv("PL_NO_MONITOR", "1")
    return Conductor(lambda m: None)


def run(app, cmd):
    asyncio.run(app.dispatch(cmd))


def test_every_command_has_exactly_one_owner(app):
    owners = {t: m.id for t, (m, _) in app.routes.items() if m}
    assert owners["go"] == "lyrics" and owners["media_play"] == "media" and owners["input_select"] == "sound"
    assert owners["listen_start"] == "ai" and owners["light_set"] == "lights" and owners["osc"] == "remote"
    with pytest.raises(ValueError, match="Unknown command"):
        run(app, {"type": "nope"})


def test_arguments_are_matched_by_name_and_checked(app):
    run(app, {"type": "go", "song": "amazing-grace", "slide": "1"})          # "1" is converted to 1
    assert app.show.live == {"song": "amazing-grace", "slide": 1}
    with pytest.raises(ValueError, match="needs 'slide'"):
        run(app, {"type": "go", "song": "amazing-grace"})


def test_turning_lights_off_refuses_its_commands_and_stops_following(app):
    console = app.module["lights"].console
    run(app, {"type": "light_look", "name": "Warm"})
    assert console.state()["look"] == "Warm"
    run(app, {"type": "module", "id": "lights", "on": False})
    with pytest.raises(ValueError, match="turned off"):
        run(app, {"type": "light_look", "name": "Cool"})
    app.show.events.emit("section", "Chorus", None)                         # nobody is listening now
    assert console.state()["look"] == "Warm"
    assert {"id": "lights", "title": "Lights", "optional": True, "on": False} in app.show.snapshot()["modules"]

    again = Conductor(lambda m: None)                                        # a restart keeps it off
    assert not again.enabled("lights")
    run(again, {"type": "module", "id": "lights", "on": True})
    again.show.events.emit("section", "Chorus", None)
    assert again.module["lights"].console.state()["look"] == again.module["lights"].console.cfg["map"]["chorus"]
    again.module["lights"].stop()


def test_core_modules_cannot_be_turned_off(app):
    with pytest.raises(ValueError, match="cannot be turned off"):
        run(app, {"type": "module", "id": "lyrics", "on": False})


def test_a_new_feature_is_one_small_class():
    class Model:                                         # the least a model needs
        def __init__(self):
            self.events, self.providers, self.modules, self.log = Events(), [], {}, []
        def set_module(self, mid, on): self.modules[mid] = on
        def say(self, text, kind="info"): self.log.append(text)
        def changed(self): pass

    class Counter(Module):
        id, title, optional = "counter", "Counter", True
        n = 0
        def state(self): return {"count": self.n}
        @command
        def add(self, by: int = 1): self.n += by
        @on("tick")
        def tick(self): self.n += 100

    a = App(Model(), lambda m: None, [Counter])
    run(a, {"type": "add", "by": "2"})
    a.events.emit("tick")
    assert a.state()["count"] == 102
    run(a, {"type": "module", "id": "counter", "on": False})
    a.events.emit("tick")
    assert a.state()["count"] == 102
