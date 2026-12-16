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
import os
import threading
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


app = FastAPI(lifespan=lifespan, title="Project Live")
app.mount("/ui", StaticFiles(directory=UI), name="ui")


@app.get("/health")
def health():
    return {"ok": True, "version": VERSION}


@app.get("/")
def operator():
    return FileResponse(UI / "operator.html")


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


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    uvicorn.run(app, host="127.0.0.1", port=ap.parse_args().port, log_level="warning")
