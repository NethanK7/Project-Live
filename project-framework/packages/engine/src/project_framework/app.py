"""App: holds the model and the modules, routes commands, runs the event bus, starts and stops things.

    app = App(model, publish, [Lyrics, Lights, ...], listener=listener)   # extra keywords become app.<name>
    app.start()                       # start every module that is turned on
    await app.run({"type": "light_look", "name": "Warm"})
    app.stop()

The model must provide: `events` (an Events bus), `providers` (a list of functions returning dicts
merged into its state), `modules` (saved on/off switches), `set_module(id, on)`, `say(text, kind)`
and `changed()`. Nothing here knows about songs, slides or lights.
"""
import asyncio
import inspect

SIMPLE = (int, float, str, bool)


def bind(fn, kind):
    """Wrap `fn` so it can be called with a message dict: fields are passed by parameter name."""
    params = [p for p in inspect.signature(fn).parameters.values()
              if p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)]

    def call(msg):
        kw = {}
        for p in params:
            if p.name in msg:
                v = msg[p.name]
                kw[p.name] = p.annotation(v) if p.annotation in SIMPLE and v is not None else v
            elif p.default is p.empty:
                raise ValueError(f"The {kind!r} command needs {p.name!r}")
        return fn(**kw)
    call.fn = fn                         # kept for the contract (contract.py)
    return call


class App:
    def __init__(self, model, publish, modules, **services):
        self.show, self.publish = model, publish
        self.events = model.events
        self.loop = None                               # the server's event loop, for other threads
        for name, service in services.items():
            setattr(self, name, service)
        self.modules = [M(self) for M in modules]
        self.module = {m.id: m for m in self.modules}
        self.routes = {"module": (None, bind(self.set_module, "module"))}
        for m in self.modules:
            for name in dir(type(m)):
                fn = getattr(m, name)
                if getattr(fn, "_command", None):
                    if fn._command in self.routes:
                        raise RuntimeError(f"Two modules handle the command {fn._command!r}")
                    self.routes[fn._command] = (m, bind(fn, fn._command))
                for event in getattr(fn, "_events", ()):
                    self.events.on(event, self._when_on(m, fn))
        model.providers.append(self.state)

    def _when_on(self, m, fn):
        return lambda *args: fn(*args) if self.enabled(m.id) else None

    # ---- modules -----------------------------------------------------------
    def enabled(self, mid):
        m = self.module.get(mid)
        return bool(m) and (not m.optional or self.show.modules.get(mid, True))

    def state(self):
        out = {"modules": [{"id": m.id, "title": m.title, "optional": m.optional, "on": self.enabled(m.id)} for m in self.modules]}
        for m in self.modules:
            out.update(m.state())
        return out

    def set_module(self, id: str, on: bool):
        m = self.module.get(id)
        if not m or not m.optional:
            raise ValueError(f"{id} cannot be turned off")
        if on == self.enabled(id):
            return
        self.show.set_module(id, on)
        (m.start if on else m.stop)()
        self.show.say(f"{m.title} turned {'on' if on else 'off'}")
        self.show.changed()

    # ---- lifecycle ----------------------------------------------------------
    def start(self):
        for m in self.modules:
            if self.enabled(m.id):
                m.start()

    def stop(self):
        for m in reversed(self.modules):
            if self.enabled(m.id):
                m.stop()

    # ---- commands ---------------------------------------------------------
    async def dispatch(self, msg):
        """Route one command; raises ValueError when it is unknown, incomplete or its module is off."""
        kind = msg.get("type")
        if kind not in self.routes:
            raise ValueError(f"Unknown command: {kind}")
        m, call = self.routes[kind]
        if m and not self.enabled(m.id):
            raise ValueError(f"{m.title} is turned off (Settings › Modules)")
        result = call(msg)
        if inspect.isawaitable(result):
            await result

    async def run(self, msg):
        """Like dispatch, but a problem goes to the Activity log instead of failing."""
        try:
            await self.dispatch(msg)
        except Exception as e:
            self.show.say(str(e), "warn")
            self.show.changed()

    def run_threadsafe(self, msg):
        """For OSC and other threads."""
        if self.loop:
            asyncio.run_coroutine_threadsafe(self.run(msg), self.loop)
