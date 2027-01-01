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


def _get(web, path, headers=()):
    """One GET straight through the ASGI app: (status, headers)."""
    out = {}
    async def go():
        sent = False
        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await asyncio.sleep(3600)
        async def send(m):
            if m["type"] == "http.response.start":
                out["status"], out["headers"] = m["status"], {k.decode(): v.decode() for k, v in m["headers"]}
        scope = {"type": "http", "method": "GET", "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
                 "headers": [(k.encode(), v.encode()) for k, v in headers], "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 80), "scheme": "http", "http_version": "1.1"}
        await web(scope, receive, send)
    asyncio.run(go())
    return out["status"], out["headers"]


def test_windows_always_revalidate_the_ui_files(tmp_path):
    # A stale cached script (WebKit keeps them) would stop a page loading after an update.
    from project_framework import Hub, create_server
    (tmp_path / "index.html").write_text("<p>hi</p>")
    (tmp_path / "main.js").write_text("export {}")
    web = create_server(App(Board(), lambda m: None, [Counter]), Hub(), ui=str(tmp_path), pages={"/": "index.html"})
    for path in ("/", "/ui/main.js", "/framework/core.js"):
        status, h = _get(web, path)
        assert status == 200 and h["cache-control"] == "no-cache", path
    _, h = _get(web, "/ui/main.js")
    assert _get(web, "/ui/main.js", [("if-none-match", h["etag"])])[0] == 304      # unchanged: still cheap


def test_every_builtin_fixture_type_encodes_and_has_a_3d_look():
    from project_framework.kits.dmx.profiles import MODELS, clean_profile
    for p in BUILTIN:
        assert p["model"] in MODELS and len(encode({}, p, {"dim": 1.0, "r": 1.0, "g": 0.0, "b": 0.0})) == len(p["channels"])
    bar = next(p for p in BUILTIN if p["id"] == "bar8")
    assert list(encode({}, bar, {"dim": 1.0, "r": 1.0, "g": 0.0, "b": 0.0})) == [255, 0, 0] * 8       # every pixel gets the colour
    assert clean_profile({"name": "Mine", "model": "laser", "channels": [{"attr": "r"}]})["model"] == "laser"
    assert clean_profile({"name": "Mine", "model": "rocket", "channels": [{"attr": "pan"}]})["model"] == "wash"


def test_a_busy_engine_never_leaves_a_window_behind():
    # Many changes in a burst: the window gets the newest state (once), and every one-off message, in order.
    from project_framework.server import MAX_BACKLOG, _Outbox

    async def go():
        box = _Outbox()
        for i in range(50):
            box.put("state", f"s{i}")
            box.put("lights", f"l{i}")
        box.put("toast", "t1"); box.put("state", "s-final"); box.put("toast", "t2")
        assert await box.take() == ["l49", "t1", "s-final", "t2"]
        for i in range(MAX_BACKLOG + 50):
            box.put("toast", f"x{i}")
        out = await box.take()
        assert len(out) == MAX_BACKLOG and out[-1] == f"x{MAX_BACKLOG + 49}"    # a stuck window loses the oldest, not the newest
    asyncio.run(go())


def test_pictures_of_the_rig_show_every_colour_a_fixture_puts_out():
    from project_framework.kits.dmx.rig import shown
    p = {b["id"]: b for b in BUILTIN}
    assert shown(p["rgbw"], {"dim": 1, "r": 0, "g": 0, "b": 0, "w": 1}) == [255, 255, 255]        # the white LED
    assert shown(p["rgbwauv"], {"dim": 1, "r": 0, "g": 0, "b": 0, "a": 1})[:2] == [255, 140]       # amber
    assert shown(p["uvbar"], {"dim": 1, "uv": 1}) == [89, 0, 255]                                    # UV only: no white base
    assert shown(p["spot16"], {"dim": 1, "color": 0.15}) == [255, 0, 0]                             # a colour wheel slot
    assert shown(p["dimmer"], {"dim": 0.5}) == [128, 128, 128]                                       # no colour: white
    assert shown(p["rgb"], {"dim": 0}) == [0, 0, 0]
