"""Project Live core: show state, listener, lighting and remote control
behind one WebSocket.

    uv run python -m core.server          then open http://127.0.0.1:8765

Windows connect to /ws. On connect they get a `library` message and a
`state` message, then every change as it happens, plus fast `live`
(audio/AI) and `lights` messages.
"""
import argparse
import asyncio
import json
import hmac
import os
import socket
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import songs as songlib
from .audio import list_inputs
from .lighting import Lights
from .listener import Listener
from .osc import OscServer
from .show import Show

UI = Path(__file__).resolve().parents[1] / "ui"
VERSION = "0.5.0"


class Hub:
    """Fans messages out to every connected window. publish() is thread-safe."""
    def __init__(self):
        self.clients, self.loop = {}, None

    def publish(self, msg):
        if self.loop:
            self.loop.call_soon_threadsafe(self._fanout, json.dumps(msg))

    def _fanout(self, data):
        for q in self.clients.values():
            if q.qsize() < 500:               # a stuck window never grows memory forever
                q.put_nowait(data)


hub = Hub()
show = Show(hub.publish)
listener = Listener(show)
lights = Lights(show, hub.publish, tempo=lambda: listener.tempo)
show.providers["lighting"] = lights.state
show.providers["version"] = lambda: VERSION
show.providers["library_path"] = lambda: str(songlib.base())
show.on_section = lights.on_section
listener.on_level = lights.feed


def dispatch_threadsafe(cmd):
    if hub.loop:
        asyncio.run_coroutine_threadsafe(run(cmd), hub.loop)


osc = OscServer(show, dispatch_threadsafe)


def ensure_monitor():
    """While nothing is recording or listening, keep the selected microphone
    open so its level meter moves. PL_NO_MONITOR=1 turns this off."""
    if os.environ.get("PL_NO_MONITOR"):
        return
    with listener._ctl:
        if listener.mode in ("record", "listen"):
            return
        if show.input["source"] != "mic":
            return listener.stop()
        try:
            listener.start("monitor", "mic", show.input.get("device"),
                           channel=show.input.get("channel"), name=show.input.get("name"))
        except Exception as e:
            show.say(f"Could not open the input: {e}", "warn")
            show.changed()


listener.on_idle = lambda: threading.Thread(target=ensure_monitor, daemon=True).start()


def resume_listening():
    i = show.input
    try:
        listener.start("listen", i["source"], i.get("device"), i.get("path"),
                       channel=i.get("channel"), name=i.get("name"))
    except Exception as e:
        show.say(f"Could not resume listening: {e}", "warn")
        show.changed()


def warm_up():
    """Run the engine once so the first real identification is not slow."""
    import numpy as np
    from engine.features import cens, profile
    from engine.identify import identify
    y = np.random.default_rng(0).normal(0, 0.1, 22050 * 6).astype(np.float32)
    c = cens(y)
    identify(y, [{"song_id": "x", "cens": c, "profile": profile(c)}])


@asynccontextmanager
async def lifespan(app):
    hub.loop = asyncio.get_running_loop()
    show.devices = list_inputs()
    default = next((d for d in show.devices if d["default"]), None)
    show.input = {"source": "mic", "device": default["id"] if default else None, "channel": None,
                  "name": default["name"] if default else None}
    session = show.restore_session()
    if session:                                    # back on the same input after a crash
        i = session.get("input") or {}
        if i.get("source") == "file" and i.get("path") in show.files:
            show.input = i
        elif i.get("source") == "mic" and any(d["name"] == i.get("name") for d in show.devices):
            d = next(d for d in show.devices if d["name"] == i["name"])
            show.input = {**i, "device": d["id"]}
    show.say(f"Project Live {VERSION} · library {songlib.base()}")
    threading.Thread(target=ensure_monitor, daemon=True).start()
    threading.Thread(target=warm_up, daemon=True).start()
    lights.start()
    osc.apply(show.osc["enabled"], show.osc["port"])
    if session and session.get("listening"):       # it was following the band: carry on
        threading.Thread(target=resume_listening, daemon=True).start()
    yield
    osc.stop()
    lights.stop()
    listener.stop()


# ---- network access ----------------------------------------------------------------
# The engine listens on every network interface so iPads and phones can reach /remote, but anything
# else (the operator window, /ws, /api, media) only answers this Mac. Remote clients log in with the
# PIN from Settings and may only send the show-control commands in REMOTE_CMDS.
LOCAL = {"127.0.0.1", "::1", "localhost"}
REMOTE_PATHS = {"/remote", "/remote.webmanifest", "/rws", "/ui/logo-mark.png", "/ui/icon.png"}
REMOTE_CMDS = {"take", "step", "go", "preview", "mode", "clear", "black", "prop", "message", "timer",
               "light_look", "playlist_activate", "listen_start", "audio_stop"}
REMOTE_LIGHT_KEYS = {"blackout", "flash", "master"}


def remote_allowed(host, path, enabled):
    return host in LOCAL or (enabled and path in REMOTE_PATHS)


def remote_cmd_ok(c):
    t = c.get("type")
    return t in REMOTE_CMDS or (t == "light_set" and c.get("key") in REMOTE_LIGHT_KEYS)


class LocalOnly:
    """ASGI middleware (covers HTTP and WebSocket) for the rule above."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            host = (scope.get("client") or ("", 0))[0]
            if not remote_allowed(host, scope["path"], show.remote["enabled"]):
                if scope["type"] == "websocket":
                    return await send({"type": "websocket.close", "code": 1008})
                await send({"type": "http.response.start", "status": 403, "headers": [(b"content-type", b"text/plain")]})
                return await send({"type": "http.response.body", "body": b"Project Live: turn on the remote in Settings > Remote control"})
        await self.app(scope, receive, send)


class PinGuard:
    """Five wrong PINs from one address locks it out for a minute."""
    def __init__(self, tries=5, lock=60):
        self.tries, self.lock, self.bad = tries, lock, {}

    def check(self, host, pin, real, now=None):
        now = time.time() if now is None else now
        n, until = self.bad.get(host, (0, 0))
        if until > now:
            return False
        if hmac.compare_digest(str(pin), real):
            self.bad.pop(host, None)
            return True
        n += 1
        self.bad[host] = (0, now + self.lock) if n >= self.tries else (n, 0)
        return False


pins = PinGuard()
remotes = {}                                   # socket -> PIN it logged in with


async def kick_remotes():
    """After the PIN is renewed or the remote turned off, sign out every iPad and phone."""
    for sock, pin in list(remotes.items()):
        if not show.remote["enabled"] or pin != show.remote["pin"]:
            remotes.pop(sock, None)
            try:
                await sock.close(1008)
            except Exception:
                pass


def lan_addresses():
    name = socket.gethostname()
    urls = [f"http://{name if name.endswith('.local') else name + '.local'}:{PORT}/remote"]
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as u:
            u.connect(("10.255.255.255", 1))             # no packet is sent; this picks the LAN interface
            urls.append(f"http://{u.getsockname()[0]}:{PORT}/remote")
    except OSError:
        pass
    return urls


PORT = 8765
show.providers["remote_urls"] = lan_addresses

app = FastAPI(lifespan=lifespan, title="Project Live")
app.add_middleware(LocalOnly)
app.mount("/ui", StaticFiles(directory=UI), name="ui")


@app.get("/health")
def health():
    return {"ok": True, "version": VERSION}


@app.get("/")
def operator():
    return FileResponse(UI / "operator.html")


@app.get("/remote")
def remote_page():
    return FileResponse(UI / "remote.html")


@app.get("/remote.webmanifest")
def remote_manifest():
    return JSONResponse({"name": "Project Live Remote", "short_name": "PL Remote", "start_url": "/remote",
                         "display": "standalone", "background_color": "#000000", "theme_color": "#000000",
                         "icons": [{"src": "/ui/icon.png", "sizes": "512x512", "type": "image/png"}]},
                        media_type="application/manifest+json")


@app.get("/audience")
def audience():
    return FileResponse(UI / "audience.html")


@app.get("/stage")
def stage():
    return FileResponse(UI / "stage.html")


@app.get("/media/{mid}")
def media(mid: str):
    path = show.media_path(mid)
    if not path or not Path(path).is_file():
        raise HTTPException(404)
    return FileResponse(path)                    # supports Range requests, so video can seek


# ---- commands ----------------------------------------------------------------
async def handle(c):
    t = c.get("type")
    simple = {
        "take": lambda: show.take(),
        "step": lambda: show.step(int(c["delta"])),
        "mode": lambda: show.set_mode(c["value"]),
        "clear": lambda: show.clear(c.get("layer", "all")),
        "black": lambda: show.set_black(c.get("on")),
        "prop": lambda: show.set_prop(c["key"], c.get("value")),
        "media_play": lambda: show.play_media(c["id"], c.get("loop")),
        "theme": lambda: show.set_theme(c["key"], c["value"]),
        "message": lambda: show.set_message(c.get("on"), c.get("text"), bool(c.get("stage"))),
        "stage": lambda: show.set_stage(c["key"], c.get("value")),
        "timer_add": lambda: show.timer_add(c.get("name", "Countdown"), int(c.get("seconds", 300))),
        "timer_set": lambda: show.timer_set(c["id"], c.get("name"), c.get("seconds")),
        "timer": lambda: show.timer_cmd(c["id"], c["cmd"]),
        "timer_delete": lambda: show.timer_delete(c["id"]),
        "ai": lambda: show.set_ai(c["key"], c["value"]),
        "playlist_new": lambda: show.playlist_new(c.get("name", "New Playlist")),
        "playlist_rename": lambda: show.playlist_rename(c["id"], c["name"]),
        "playlist_delete": lambda: show.playlist_delete(c["id"]),
        "playlist_activate": lambda: show.playlist_activate(c["id"]),
        "playlist_items": lambda: show.playlist_items(c["id"], c["items"]),
        "setlist": lambda: show.set_setlist(c["songs"]),
        "song_delete": lambda: show.delete_song(c["id"]),
        "forget": lambda: show.forget(c["song"]),
        "media_remove": lambda: show.media_remove(c["id"]),
        "light_look": lambda: lights.set_look(c["name"]),
        "light_set": lambda: lights.set(c["key"], c["value"]),
    }
    if t in simple:
        simple[t]()
    elif t == "go":
        show.go(c["song"], int(c["slide"]))
    elif t == "preview":
        show.set_preview(c["song"], int(c["slide"]))
    elif t == "song_save":
        show.save_song(c.get("id"), c.get("title", ""), c.get("artist", ""), c.get("text", ""),
                       arrangement=c.get("arrangement", []), ccli=c.get("ccli", ""),
                       key=c.get("key", ""), bpm=c.get("bpm", ""))
    elif t == "song_import":
        await asyncio.to_thread(show.import_songs, c.get("paths", []))
    elif t == "media_add":
        await asyncio.to_thread(show.media_add, c.get("paths", []))
    elif t == "remote":
        show.set_remote(c.get("enabled"), bool(c.get("renew_pin")))
        await kick_remotes()
    elif t == "osc":
        show.set_osc(c.get("enabled"), c.get("port"))
        await asyncio.to_thread(osc.apply, show.osc["enabled"], show.osc["port"])
    elif t == "devices_refresh":
        if show.audio["mode"] != "idle":
            raise ValueError("Stop recording or listening before re-scanning audio devices")
        await asyncio.to_thread(listener.stop)
        show.devices = await asyncio.to_thread(list_inputs, True)
        show.changed()
        await asyncio.to_thread(ensure_monitor)
    elif t in ("input_select", "input_add", "input_remove"):
        if show.audio["mode"] != "idle":
            raise ValueError("Stop recording or listening before changing the input")
        if t == "input_select":
            show.select_input(c["source"], c.get("device"), c.get("path"), c.get("channel"))
        elif t == "input_add":
            show.add_file(c["path"])
        else:
            show.remove_file(c["path"])
        await asyncio.to_thread(ensure_monitor)
    elif t in ("listen_start", "record_start"):
        i = show.input                               # always the input selected in the Inputs row
        await asyncio.to_thread(listener.start, "listen" if t == "listen_start" else "record",
                                i["source"], i.get("device"), i.get("path"), c.get("song"),
                                channel=i.get("channel"), name=i.get("name"))
    elif t == "audio_stop":
        await asyncio.to_thread(listener.stop)
    else:
        raise ValueError(f"Unknown command: {t}")


async def run(cmd):
    """Run a command; problems go to the Activity log instead of crashing."""
    try:
        await handle(cmd)
    except Exception as e:
        show.say(str(e), "warn")
        show.changed()


# ---- HTTP API (Stream Deck "Website" actions, Companion, scripts) -------------
@app.get("/api/status")
def api_status():
    s = show.snapshot()
    o = s["output"]
    return {"song": o["title"], "section": o["section"], "slide": o["index"], "text": o["text"],
            "mode": s["mode"], "audio": s["audio"]["mode"], "look": s["lighting"]["look"]}


API = {"next": {"type": "step", "delta": 1}, "prev": {"type": "step", "delta": -1},
       "take": {"type": "take"}, "black": {"type": "black"},
       "listen": {"type": "listen_start"}, "stop": {"type": "audio_stop"}}


@app.api_route("/api/{action}", methods=["GET", "POST"])
async def api_action(action: str):
    if action not in API:
        raise HTTPException(404, f"Unknown action. Try one of: {', '.join(API)}")
    await run(dict(API[action]))
    return JSONResponse({"ok": True})


@app.api_route("/api/{group}/{value}", methods=["GET", "POST"])
async def api_group(group: str, value: str):
    cmd = {"clear": {"type": "clear", "layer": value}, "mode": {"type": "mode", "value": value},
           "look": {"type": "light_look", "name": value}}.get(group)
    if not cmd:
        raise HTTPException(404)
    await run(cmd)
    return JSONResponse({"ok": True})


# ---- WebSocket --------------------------------------------------------------------
@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    q = asyncio.Queue()
    hub.clients[sock] = q
    q.put_nowait(json.dumps(show.library_snapshot()))
    q.put_nowait(json.dumps(show.snapshot()))

    async def writer():
        while True:
            await sock.send_text(await q.get())

    w = asyncio.create_task(writer())
    try:
        while True:
            await run(json.loads(await sock.receive_text()))
    except WebSocketDisconnect:
        pass
    finally:
        w.cancel()
        hub.clients.pop(sock, None)


@app.websocket("/rws")
async def rws(sock: WebSocket):
    """The iPad / phone remote: PIN first, then the same messages as /ws, show-control commands only."""
    await sock.accept()
    host = (sock.client.host if sock.client else "")
    try:
        hello = json.loads(await asyncio.wait_for(sock.receive_text(), 10))
    except Exception:
        return await sock.close(1008)
    pin = str(hello.get("pin", ""))
    if hello.get("type") != "auth" or not pins.check(host, pin, show.remote["pin"]):
        await sock.send_text(json.dumps({"type": "auth", "ok": False}))
        return await sock.close(1008)
    await sock.send_text(json.dumps({"type": "auth", "ok": True}))
    remotes[sock] = pin
    q = asyncio.Queue()
    hub.clients[sock] = q
    q.put_nowait(json.dumps(show.library_snapshot()))
    q.put_nowait(json.dumps(show.snapshot()))

    async def writer():
        while True:
            await sock.send_text(await q.get())

    w = asyncio.create_task(writer())
    try:
        while True:
            c = json.loads(await sock.receive_text())
            if remotes.get(sock) != show.remote["pin"] or not show.remote["enabled"]:
                break
            if isinstance(c, dict) and remote_cmd_ok(c):
                await run(c)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        w.cancel()
        hub.clients.pop(sock, None)
        remotes.pop(sock, None)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    PORT = ap.parse_args().port
    # every interface, so iPads can reach /remote; LocalOnly keeps the rest to this Mac
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
