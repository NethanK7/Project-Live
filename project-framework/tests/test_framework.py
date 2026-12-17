"""Project Framework on its own: modules, commands, events, switching modules off, the model,
network access, PINs, and the DMX kit's encoding and packets."""
import asyncio

import pytest
from project_framework import Access, App, Events, StateModel, Module, PinGuard, command, on
from project_framework.kits.dmx import packets
from project_framework.kits.dmx.profiles import BUILTIN
from project_framework.kits.dmx.rig import clashes, encode, next_address


class Board(StateModel):
    def __init__(self, publish=lambda m: None, settings=None):
        super().__init__(publish, settings)
        self.n = 0

    def state(self):
        return {"n": self.n}


class Counter(Module):
    id, title = "counter", "Counter"

    @command
    def add(self, by: int = 1):
        self.show.n += by
        self.app.events.emit("added", by)

    @command("reset")
    async def zero(self):
        self.show.n = 0


class Echo(Module):
    id, title, optional = "echo", "Echo", True
    heard = []

    def state(self):
        return {"echoes": len(self.heard)}

    @on("added")
    def hear(self, by):
        self.heard.append(by)


def run(app, msg):
    asyncio.run(app.dispatch(msg))


def test_commands_take_their_arguments_by_name():
    a = App(Board(), lambda m: None, [Counter, Echo])
    run(a, {"type": "add", "by": "3"})                    # converted to int
    run(a, {"type": "add"})                               # the default
    assert a.show.n == 4
    run(a, {"type": "reset"})
    assert a.show.n == 0
    with pytest.raises(ValueError, match="Unknown command"):
        run(a, {"type": "nope"})


def test_events_reach_modules_only_while_they_are_on(tmp_path):
    Echo.heard = []
    board = Board(settings=tmp_path / "s.json")
    a = App(board, lambda m: None, [Counter, Echo])
    run(a, {"type": "add", "by": 2})
    run(a, {"type": "module", "id": "echo", "on": False})
    run(a, {"type": "add", "by": 5})
    assert Echo.heard == [2]
    snap = board.snapshot()
    assert snap["n"] == 7 and snap["echoes"] == 1 and {"id": "echo", "title": "Echo", "optional": True, "on": False} in snap["modules"]
    assert not App(Board(settings=tmp_path / "s.json"), lambda m: None, [Counter, Echo]).enabled("echo")   # remembered
    with pytest.raises(ValueError, match="cannot be turned off"):
        run(a, {"type": "module", "id": "counter", "on": False})


def test_two_modules_cannot_own_one_command():
    class Twin(Module):
        id = "twin"

        @command
        def add(self):
            pass
    with pytest.raises(RuntimeError, match="Two modules"):
        App(Board(), lambda m: None, [Counter, Twin])


def test_a_failing_event_handler_does_not_stop_the_others():
    ev, got = Events(), []
    ev.on("x", lambda: 1 / 0)
    ev.on("x", lambda: got.append(1))
    ev.emit("x")
    assert got == [1]


def test_access_and_pins():
    sent = []

    async def inner(scope, receive, send):
        sent.append("app")

    async def send(msg):
        sent.append(msg.get("status") or msg["type"])

    gate = Access(inner)                                  # default: this computer only
    asyncio.run(gate({"type": "http", "path": "/", "client": ("127.0.0.1", 1)}, None, send))
    asyncio.run(gate({"type": "http", "path": "/", "client": ("10.0.0.9", 1)}, None, send))
    asyncio.run(gate({"type": "websocket", "path": "/ws", "client": ("10.0.0.9", 1)}, None, send))
    assert sent[:3] == ["app", 403, "http.response.body"] and sent[-1] == "websocket.close"
    g = PinGuard()
    assert g.check("a", "1234", "1234", now=0)
    for _ in range(5):
        g.check("a", "0000", "1234", now=1)
    assert not g.check("a", "1234", "1234", now=2) and g.check("a", "1234", "1234", now=70)


def test_dmx_kit_encodes_patches_and_packs():
    P = {p["id"]: p for p in BUILTIN}
    assert encode({}, P["rgbw"], {"dim": 1, "r": 1, "g": 1, "b": 1}) == bytes([0, 0, 0, 255])
    fx = [{"id": 1, "profile": "rgb", "universe": 1, "address": 1}, {"id": 2, "profile": "rgb", "universe": 1, "address": 3}]
    assert clashes(fx, P) == [1, 2] and next_address(fx, P, 1, 3) == 6
    assert packets.artnet_packet(0, bytes(512))[:8] == b"Art-Net\0" and len(packets.sacn_packet(1, bytes(3))) == 638
