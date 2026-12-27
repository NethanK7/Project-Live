"""The engine's front door: HTTP pages, one WebSocket per window, and who may connect.

    hub = Hub()
    core = MyApp(hub.publish)                  # an App; publish(msg) reaches every window
    web = create_server(core, hub, ui="path/to/ui", pages={"/": "index.html"}, title="My app")
    uvicorn.run(web, host="127.0.0.1", port=8765)

Every window connects to /ws. It receives a `library` and a `state` message on connect (from the
model's library_snapshot() and snapshot()), then every change as the app publishes it. What it sends
back are commands ({"type": ...}), run by App.run(). The framework's own UI files are served at
/framework/, the app's at /ui/.
"""
import asyncio
import hmac
import json
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# the window side: inside the package when installed, packages/ui in a source checkout
_here = Path(__file__).resolve().parent
FRAMEWORK_UI = _here / "ui" if (_here / "ui").is_dir() else _here.parents[2] / "ui"
LOCAL = {"127.0.0.1", "::1", "localhost"}


# Snapshots: a newer one replaces any still waiting to be sent, so a busy engine never makes a window
# fall behind (or lose the latest state). Other messages (toasts, one-off events) all go out in order.
SNAPSHOTS = ("state", "library", "lights", "live")
MAX_BACKLOG = 500


class _Outbox:
    """One window's messages waiting to be sent."""
    def __init__(self):
        self.items, self.ready = deque(), asyncio.Event()

    def put(self, kind, data):
        self.items.append((kind, data))
        if len(self.items) > MAX_BACKLOG:     # a stuck window: forget the oldest, never the newest
            self.items.popleft()
        self.ready.set()

    async def take(self):
        """Everything waiting, with only the newest of each snapshot kind (in its newest position)."""
        await self.ready.wait()
        self.ready.clear()
        items, self.items = list(self.items), deque()
        last = {k: i for i, (k, _) in enumerate(items) if k in SNAPSHOTS}
        return [d for i, (k, d) in enumerate(items) if k not in SNAPSHOTS or last[k] == i]


class Hub:
    """Fans messages out to every connected window. publish() is thread-safe."""
    def __init__(self):
        self.clients, self.loop, self.model = {}, None, None

    def publish(self, msg):
        if self.loop:
            self.loop.call_soon_threadsafe(self._fanout, msg.get("type"), json.dumps(msg))

    def _fanout(self, kind, data):
        for box in self.clients.values():
            box.put(kind, data)

    async def serve(self, sock, receive):
        """Stream the model's library, state and every change to `sock`; hand each message it sends
        to `receive` (which returns False to close the connection)."""
        box = _Outbox()
        self.clients[sock] = box
        if hasattr(self.model, "library_snapshot"):
            box.put("library", json.dumps(self.model.library_snapshot()))
        box.put("state", json.dumps(self.model.snapshot()))

        async def writer():
            while True:
                for data in await box.take():
                    await sock.send_text(data)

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


class Access:
    """ASGI middleware: allowed(host, path) decides every HTTP request and WebSocket (default: this computer only)."""
    def __init__(self, app, allowed=None):
        self.app, self.allowed = app, allowed or (lambda host, path: host in LOCAL)

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            host = (scope.get("client") or ("", 0))[0]
            if not self.allowed(host, scope["path"]):
                if scope["type"] == "websocket":
                    return await send({"type": "websocket.close", "code": 1008})
                await send({"type": "http.response.start", "status": 403, "headers": [(b"content-type", b"text/plain")]})
                return await send({"type": "http.response.body", "body": b"Not allowed from this device"})
        await self.app(scope, receive, send)


class PinGuard:
    """Checks a PIN; five wrong tries from one address lock it out for a minute."""
    def __init__(self, tries=5, lock=60):
        self.tries, self.lock, self.bad = tries, lock, {}

    def check(self, host, pin, real, now=None):
        now = time.time() if now is None else now
        n, until = self.bad.get(host, (0, 0))
        if until > now:
            return False
        if hmac.compare_digest(str(pin), str(real)):
            self.bad.pop(host, None)
            return True
        n += 1
        self.bad[host] = (0, now + self.lock) if n >= self.tries else (n, 0)
        return False


def create_server(core, hub, ui, pages, title="App", version="", allowed=None):
    """A FastAPI app around `core`: /health, /ws, the pages, /ui/ (the app's files), /framework/."""
    hub.model = core.show

    @asynccontextmanager
    async def lifespan(_):
        hub.loop = core.loop = asyncio.get_running_loop()
        core.start()
        yield
        core.stop()

    web = FastAPI(lifespan=lifespan, title=title)
    web.add_middleware(Access, allowed=allowed)

    @web.middleware("http")
    async def revalidate(request, call_next):
        # Windows must ask for fresh files after every update: without this, WebKit (the Mac app) keeps
        # serving old scripts from its cache, and a page whose imports changed never loads. Unchanged
        # files still come back as a quick 304 thanks to their ETag.
        response = await call_next(request)
        response.headers.setdefault("Cache-Control", "no-cache")
        return response
    web.mount("/framework", StaticFiles(directory=FRAMEWORK_UI), name="framework")
    web.mount("/ui", StaticFiles(directory=ui), name="ui")

    @web.get("/health")
    def health():
        return {"ok": True, "version": version}

    for path, file in pages.items():
        web.add_api_route(path, lambda f=file: FileResponse(Path(ui) / f), methods=["GET"], include_in_schema=False)

    @web.websocket("/ws")
    async def ws(sock: WebSocket):
        await sock.accept()
        await hub.serve(sock, core.run)

    return web
