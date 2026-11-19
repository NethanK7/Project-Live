"""Project Live core: show state + listener behind one WebSocket.

    uv run python -m core.server          then open http://127.0.0.1:8765
"""
import argparse
import asyncio
import json
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .audio import list_inputs
from .lighting import Lights
from .listener import Listener
from .show import Show

UI = Path(__file__).resolve().parents[1] / "ui"


class Hub:
    """Fans messages out to every connected window. publish() is thread-safe."""
    def __init__(self):
        self.clients, self.loop = {}, None

    def publish(self, msg):
        if self.loop:
            self.loop.call_soon_threadsafe(self._fanout, json.dumps(msg))

    def _fanout(self, data):
        for q in self.clients.values():
            q.put_nowait(data)


hub = Hub()
show = Show(hub.publish)
listener = Listener(show)
lights = Lights(show, hub.publish)
show.providers["lighting"] = lights.state
show.on_section = lights.on_section
listener.on_level = lights.feed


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
            listener.start("monitor", "mic", show.input.get("device"))
        except Exception as e:
            show.say(f"Could not open the input: {e}", "warn")
            show.changed()


listener.on_idle = lambda: threading.Thread(target=ensure_monitor, daemon=True).start()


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
    show.input = {"source": "mic", "device": next((d["id"] for d in show.devices if d["default"]), None)}
    threading.Thread(target=ensure_monitor, daemon=True).start()
    threading.Thread(target=warm_up, daemon=True).start()
    lights.start()
    yield
    lights.stop()
    listener.stop()


app = FastAPI(lifespan=lifespan)
app.mount("/ui", StaticFiles(directory=UI), name="ui")


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/")
def operator():
    return FileResponse(UI / "operator.html")


@app.get("/audience")
def audience():
    return FileResponse(UI / "audience.html")


@app.get("/stage")
def stage():
    return FileResponse(UI / "stage.html")


async def handle(c):
    t = c.get("type")
    if t == "go":
        show.go(c["song"], int(c["slide"]))
    elif t == "preview":
        show.set_preview(c["song"], int(c["slide"]))
    elif t == "take":
        show.take()
    elif t == "step":
        show.step(int(c["delta"]))
    elif t == "blank":
        show.set_blank(c["value"])
    elif t == "mode":
        show.set_mode(c["value"])
    elif t == "look":
        show.set_look(c["key"], c["value"])
    elif t == "message":
        show.set_message(c.get("on"), c.get("text"))
    elif t == "logo":
        show.set_logo(c["on"])
    elif t in ("input_select", "input_add", "input_remove"):
        if show.audio["mode"] != "idle":
            raise ValueError("Stop recording or listening before changing the input")
        if t == "input_select":
            show.select_input(c["source"], c.get("device"), c.get("path"))
        elif t == "input_add":
            show.add_file(c["path"])
        else:
            show.remove_file(c["path"])
        await asyncio.to_thread(ensure_monitor)
    elif t == "light_look":
        lights.set_look(c["name"])
    elif t == "light_set":
        lights.set(c["key"], c["value"])
    elif t == "setlist":
        show.set_setlist(c["songs"])
    elif t == "song_save":
        show.save_song(c.get("id"), c["title"], c.get("artist", ""), c["text"])
    elif t == "song_delete":
        show.delete_song(c["id"])
    elif t == "forget":
        show.forget(c["song"])
    elif t in ("listen_start", "record_start"):
        i = show.input                               # always the input selected in the Inputs row
        await asyncio.to_thread(listener.start, "listen" if t == "listen_start" else "record",
                                i["source"], i.get("device"), i.get("path"), c.get("song"))
    elif t == "audio_stop":
        await asyncio.to_thread(listener.stop)


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    q = asyncio.Queue()
    hub.clients[sock] = q
    q.put_nowait(json.dumps(show.snapshot()))

    async def writer():
        while True:
            await sock.send_text(await q.get())

    w = asyncio.create_task(writer())
    try:
        while True:
            cmd = json.loads(await sock.receive_text())
            try:
                await handle(cmd)
            except Exception as e:
                show.say(str(e), "warn")
                show.changed()
    except WebSocketDisconnect:
        pass
    finally:
        w.cancel()
        hub.clients.pop(sock, None)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    uvicorn.run(app, host="127.0.0.1", port=ap.parse_args().port, log_level="warning")
