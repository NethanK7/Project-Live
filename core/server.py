"""Project Live engine: HTTP and WebSocket transport around the App (core/app.py).

    uv run python -m core.server          then open http://127.0.0.1:8765

Windows connect to /ws. On connect they get a `library` message and a `state` message, then every
change as it happens, plus fast `live` (audio/AI) and `lights` messages. They send commands back
as JSON objects with a `type`; App.run() routes each to its module.

This file holds no show logic: only pages, sockets, who may connect, and the HTTP API.
"""
import argparse
import asyncio
import hmac
import json
import socket
import time
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .app import VERSION, App

UI = Path(__file__).resolve().parents[1] / "ui"
PORT = 8765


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

    async def serve(self, sock, receive):
        """Stream library, state and every change to `sock`; hand each message it sends to `receive`
        (which returns False to close the connection)."""
        q = asyncio.Queue()
        self.clients[sock] = q
        q.put_nowait(json.dumps(show.library_snapshot()))
        q.put_nowait(json.dumps(show.snapshot()))

        async def writer():
            while True:
                await sock.send_text(await q.get())

        w = asyncio.create_task(writer())
        try:
            while True:
                if await receive(json.loads(await sock.receive_text())) is False:
                    break
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            w.cancel()
            self.clients.pop(sock, None)


hub = Hub()
core = App(hub.publish)
show = core.show


@asynccontextmanager
async def lifespan(_):
    hub.loop = core.loop = asyncio.get_running_loop()
    core.start()
    yield
    core.stop()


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


core.on_remote_change.append(kick_remotes)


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


show.providers["remote_urls"] = lan_addresses

app = FastAPI(lifespan=lifespan, title="Project Live")
app.add_middleware(LocalOnly)
app.mount("/ui", StaticFiles(directory=UI), name="ui")


# ---- pages ---------------------------------------------------------------------
@app.get("/health")
def health():
    return {"ok": True, "version": VERSION}


PAGES = {"/": "operator.html", "/audience": "audience.html", "/stage": "stage.html", "/remote": "remote.html"}
for _path, _file in PAGES.items():
    app.add_api_route(_path, lambda f=_file: FileResponse(UI / f), methods=["GET"], include_in_schema=False)


@app.get("/remote.webmanifest")
def remote_manifest():
    return JSONResponse({"name": "Project Live Remote", "short_name": "PL Remote", "start_url": "/remote",
                         "display": "standalone", "background_color": "#000000", "theme_color": "#000000",
                         "icons": [{"src": "/ui/icon.png", "sizes": "512x512", "type": "image/png"}]},
                        media_type="application/manifest+json")


@app.get("/media/{mid}")
def media(mid: str):
    path = show.media_path(mid)
    if not path or not Path(path).is_file():
        raise HTTPException(404)
    return FileResponse(path)                    # supports Range requests, so video can seek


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
    await core.run(dict(API[action]))
    return JSONResponse({"ok": True})


@app.api_route("/api/{group}/{value}", methods=["GET", "POST"])
async def api_group(group: str, value: str):
    cmd = {"clear": {"type": "clear", "layer": value}, "mode": {"type": "mode", "value": value},
           "look": {"type": "light_look", "name": value}}.get(group)
    if not cmd:
        raise HTTPException(404)
    await core.run(cmd)
    return JSONResponse({"ok": True})


# ---- WebSockets -------------------------------------------------------------------
@app.websocket("/ws")
async def ws(sock: WebSocket):
    """Windows on this Mac: every command."""
    await sock.accept()
    await hub.serve(sock, core.run)


@app.websocket("/rws")
async def rws(sock: WebSocket):
    """The iPad / phone remote: PIN first, then the same messages as /ws, show-control commands only."""
    await sock.accept()
    host = sock.client.host if sock.client else ""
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

    async def receive(c):
        if remotes.get(sock) != show.remote["pin"] or not show.remote["enabled"]:
            return False                         # signed out: close
        if isinstance(c, dict) and remote_cmd_ok(c):
            await core.run(c)

    try:
        await hub.serve(sock, receive)
    finally:
        remotes.pop(sock, None)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=PORT)
    PORT = ap.parse_args().port
    # every interface, so iPads can reach /remote; LocalOnly keeps the rest to this Mac
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
