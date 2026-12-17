"""Project Live's engine on the network, built on Project Framework's server (project_framework.server).

    uv run python -m conductor            then open http://127.0.0.1:8765

The framework gives /ws, /health, the pages and the framework's UI; this file adds what is Project
Live's own: the iPad / phone remote (with its PIN and its limited commands), the HTTP API for Stream
Deck and Companion, media files, and the audio of a song's lighting timeline.
"""
import asyncio
import json
import socket
from pathlib import Path

from fastapi import HTTPException, WebSocket
from fastapi.responses import FileResponse, JSONResponse
from project_framework import Hub, PinGuard, create_server
from project_framework.server import LOCAL

from . import VERSION
from .app import Conductor

UI = Path(__file__).resolve().parents[1] / "ui"
PORT = 8765

hub = Hub()
core = Conductor(hub.publish)
show = core.show


# ---- network access ----------------------------------------------------------------
# The engine listens on every network interface so iPads and phones can reach /remote, but anything
# else (the operator window, /ws, /api, media) only answers this Mac. Remote clients log in with the
# PIN from Settings and may only send the show-control commands in REMOTE_CMDS.
REMOTE_PATHS = {"/remote", "/remote.webmanifest", "/rws", "/ui/logo-mark.png", "/ui/icon.png"}   # the rest: this Mac only
REMOTE_CMDS = {"take", "step", "go", "preview", "mode", "clear", "black", "prop", "message", "timer",
               "light_look", "light_go", "light_back", "light_tap", "playlist_activate", "listen_start", "audio_stop"}
REMOTE_LIGHT_KEYS = {"blackout", "flash", "master"}


def remote_allowed(host, path, enabled):
    return host in LOCAL or (enabled and path in REMOTE_PATHS)


def remote_cmd_ok(c):
    t = c.get("type")
    return t in REMOTE_CMDS or (t == "light_set" and c.get("key") in REMOTE_LIGHT_KEYS)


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


core.events.on("remote", lambda: asyncio.ensure_future(kick_remotes()))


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


show.providers.append(lambda: {"remote_urls": lan_addresses()})

app = create_server(core, hub, ui=UI, title="Project Live", version=VERSION,
                    pages={"/": "operator.html", "/audience": "audience.html", "/stage": "stage.html", "/remote": "remote.html"},
                    allowed=lambda host, path: remote_allowed(host, path, show.remote["enabled"]))


@app.get("/remote.webmanifest")
def remote_manifest():
    return JSONResponse({"name": "Project Live Remote", "short_name": "PL Remote", "start_url": "/remote",
                         "display": "standalone", "background_color": "#000000", "theme_color": "#000000",
                         "icons": [{"src": "/ui/icon.png", "sizes": "512x512", "type": "image/png"}]},
                        media_type="application/manifest+json")


@app.get("/song-audio/{song}")
def song_audio(song: str):
    """The audio a song's lighting timeline was made from, so the window can play along."""
    lights = core.module.get("lights")
    path = lights.console.audio_path(song) if lights else None
    if not path:
        raise HTTPException(404)
    return FileResponse(path)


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

