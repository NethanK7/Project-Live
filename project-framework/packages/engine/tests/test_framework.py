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


# ---- RDM over Art-Net: finding the fixtures that are plugged in -------------------------------------
def _rdm_reply(src, pid, data, cc=0x21, rtype=0):
    import struct
    msg = (bytes([0xCC, 1, 24 + len(data)]) + bytes.fromhex("7FF000000001") + bytes.fromhex(src.replace(":", ""))
           + bytes([1, rtype, 0]) + struct.pack(">HBHB", 0, cc, pid, len(data)) + data)
    return msg + struct.pack(">H", sum(msg) & 0xFFFF)


def _tod(address, uids):
    return (b"Art-Net\0" + b"\x00\x81" + bytes([0, 14, 1, 1]) + bytes(6) + bytes([0, address >> 8, 0, address & 0xFF, 0, len(uids), 0,
            len(uids)]) + b"".join(bytes.fromhex(u.replace(":", "")) for u in uids))


def _info(start=17, footprint=12):
    import struct
    return struct.pack(">HHHIHBBHHB", 0x0100, 0x1234, 0x0101, 1, footprint, 2, 5, start, 0, 1)


def test_rdm_get_has_a_good_checksum():
    m = packets.rdm_get("0001:00000042", "7FF0:00000001", packets.DEVICE_INFO, tn=3)
    assert len(m) == 26 and m[:3] == bytes([0xCC, 1, 24]) and m[20] == 0x20 and m[21:23] == b"\x00\x60"
    assert int.from_bytes(m[24:26], "big") == sum(m[:24])
    assert packets.parse_rdm_response(m) is None                              # a GET is not a response


def test_device_info_inside_artrdm():
    wire = packets.artrdm_packet(16, _rdm_reply("0001:00000042", packets.DEVICE_INFO, _info()))
    assert wire[21] == 0 and wire[23] == 16 and wire[24] == 0x01              # Net, Address, no 0xCC on the wire
    r = packets.parse_rdm_response(packets.parse_artrdm(wire))
    assert r["uid"] == "0001:00000042" and r["pid"] == 0x60 and r["ack"]
    info = packets.parse_device_info(r["data"])
    assert info["footprint"] == 12 and info["start"] == 17 and info["personality"] == [2, 5] and info["model_id"] == 0x1234
    bad = bytearray(packets.parse_artrdm(wire)); bad[-1] ^= 1
    assert packets.parse_rdm_response(bytes(bad)) is None


def test_arttoddata_and_request():
    tod = packets.parse_arttoddata(_tod(0x0103, ["0001:00000042", "7A70:DEADBEEF"]))
    assert tod == {"address": 0x0103, "uids": ["0001:00000042", "7A70:DEADBEEF"]}
    req = packets.arttodrequest_packet([0x0103])
    assert len(req) == 56 and req[8:10] == b"\x00\x80" and req[21] == 1 and req[23] == 1 and req[24] == 3
    assert packets.parse_arttoddata(packets.artpoll_packet()) is None


def test_artpoll_reply_output_ports():
    r = bytearray(239)
    r[:10] = b"Art-Net\0\x00\x21"
    r[10:14] = bytes([2, 0, 0, 9])
    r[18], r[19], r[173] = 0, 1, 2
    r[174:176] = bytes([0x80, 0x80])
    r[190:192] = bytes([0, 1])
    r[201:207] = bytes([0xAA, 0xBB, 0xCC, 0, 1, 2])
    node = packets.parse_artpoll_reply(bytes(r))
    assert node["ports"] == [16, 17] and node["mac"] == "aa:bb:cc:00:01:02" and node["ip"] == "2.0.0.9"


def test_rdm_discover_talks_to_a_fake_node(monkeypatch):
    from project_framework.kits.dmx import outputs
    uid, ip = "0001:00000042", "2.0.0.9"

    class Sock:
        def __init__(self):
            self.inbox = []
        def sendto(self, data, addr):
            assert addr == (ip, packets.ARTNET_PORT)
            if data[8:10] == b"\x00\x80":
                self.inbox.append(_tod(16, [uid]))
            else:
                get = packets.parse_artrdm(data)
                pid = int.from_bytes(get[21:23], "big")
                body = {0x60: _info(), 0x81: b"Acme\0", 0x80: b"Wash 7", 0x82: b""}[pid]
                self.inbox.append(b"garbage")
                self.inbox.append(packets.artrdm_packet(16, _rdm_reply(uid, pid, body)))
        def settimeout(self, t):
            pass
        def recvfrom(self, n):
            if not self.inbox:
                raise TimeoutError
            return self.inbox.pop(0), (ip, 6454)
        def close(self):
            pass

    monkeypatch.setattr(outputs, "_artnet_socket", Sock)
    assert outputs.rdm_discover([{"ip": ip, "ports": [16]}], wait=1) == [
        {"uid": uid, "node": ip, "universe": 17, "address": 17, "footprint": 12, "category": 257, "manufacturer": "Acme", "model": "Wash 7",
         "label": "", "personality": [2, 5]}]
