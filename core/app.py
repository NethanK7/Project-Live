"""The controller: one Show (the model), the listener, and the feature modules around them.

Every command from any window, the iPad remote, OSC or the HTTP API goes through App.run():
it is routed to the module that owns its `type`. Commands of a module the operator turned off are
refused. The state message every window gets is the Show's snapshot plus what modules add to it.

    app = App(publish)        publish(msg) sends a message to every window (thread-safe)
    app.start() / app.stop() on launch and quit
    await app.run(cmd)
"""
import asyncio
import inspect

from . import songs as songlib
from .listener import Listener
from .modules import MODULES
from .show import Show

VERSION = "0.6.0"


class App:
    def __init__(self, publish):
        self.publish = publish
        self.loop = None                     # the server's event loop, for commands from other threads
        self.session = None                  # what was running before a crash, read at start
        self.on_remote_change = []           # async hooks run after the remote's PIN or switch changes
        self.show = Show(publish)
        self.listener = Listener(self.show)
        self.modules = [M(self) for M in MODULES]
        self.module = {m.id: m for m in self.modules}
        self.routes = {"module": (None, self.set_module)}
        for m in self.modules:
            for t, fn in m.commands().items():
                if t in self.routes:
                    raise RuntimeError(f"Two modules handle the command {t!r}")
                self.routes[t] = (m, fn)
        p = self.show.providers
        p["modules"] = self.module_list
        p["version"] = lambda: VERSION
        p["library_path"] = lambda: str(songlib.base())

    # ---- modules -----------------------------------------------------------
    def enabled(self, mid):
        m = self.module.get(mid)
        return bool(m) and (not m.optional or self.show.modules.get(mid, True))

    def module_list(self):
        return [{"id": m.id, "title": m.title, "optional": m.optional, "on": self.enabled(m.id)} for m in self.modules]

    def set_module(self, c):
        m = self.module.get(c.get("id"))
        if not m or not m.optional:
            raise ValueError(f"{c.get('id')} cannot be turned off")
        on = bool(c.get("on"))
        if on == self.enabled(m.id):
            return
        self.show.set_module(m.id, on)
        (m.start if on else m.stop)()
        self.show.say(f"{m.title} turned {'on' if on else 'off'}")
        self.show.changed()

    # ---- lifecycle ----------------------------------------------------------
    def start(self):
        self.session = self.show.restore_session() or {}
        self.show.say(f"Project Live {VERSION} · library {songlib.base()}")
        for m in self.modules:
            if self.enabled(m.id):
                m.start()

    def stop(self):
        for m in reversed(self.modules):
            if self.enabled(m.id):
                m.stop()

    # ---- commands ---------------------------------------------------------
    async def dispatch(self, c):
        """Route one command; raises ValueError when it is unknown or its module is off."""
        t = c.get("type")
        if t not in self.routes:
            raise ValueError(f"Unknown command: {t}")
        m, fn = self.routes[t]
        if m and not self.enabled(m.id):
            raise ValueError(f"{m.title} is turned off (Settings › Modules)")
        result = fn(c)
        if inspect.isawaitable(result):
            await result

    async def run(self, c):
        """Like dispatch, but a problem goes to the Activity log instead of failing."""
        try:
            await self.dispatch(c)
        except Exception as e:
            self.show.say(str(e), "warn")
            self.show.changed()

    def dispatch_threadsafe(self, c):
        """For OSC and other threads."""
        if self.loop:
            asyncio.run_coroutine_threadsafe(self.run(c), self.loop)
