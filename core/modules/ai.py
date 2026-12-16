"""AI: listens to the band, recognises the song and follows the slides (Listen), and learns a
song's music from one recording (Teach). Turned off, Project Live is a manual presenter."""
import asyncio
import threading

from .base import Module


class AI(Module):
    id, title, optional = "ai", "AI", True

    def __init__(self, app):
        super().__init__(app)
        self.listener = app.listener

    def commands(self):
        s = self.show
        return {
            "listen_start": lambda c: self._start("listen", c),
            "record_start": lambda c: self._start("record", c),
            "audio_stop": lambda c: asyncio.to_thread(self.listener.stop),
            "ai": lambda c: s.set_ai(c["key"], c["value"]),
            "forget": lambda c: s.forget(c["song"]),
        }

    def _start(self, mode, c):
        i = self.show.input                       # always the input selected on the Sound page
        return asyncio.to_thread(self.listener.start, mode, i["source"], i.get("device"), i.get("path"), c.get("song"),
                                 channel=i.get("channel"), name=i.get("name"))

    def start(self):
        threading.Thread(target=warm_up, daemon=True).start()
        if (self.app.session or {}).get("listening"):         # it was following the band before a crash: carry on
            threading.Thread(target=self._resume, daemon=True).start()
            self.app.session["listening"] = False

    def stop(self):
        if self.listener.mode in ("listen", "record"):
            self.listener.stop()                     # the Sound module goes back to metering the input

    def _resume(self):
        i = self.show.input
        try:
            self.listener.start("listen", i["source"], i.get("device"), i.get("path"),
                                channel=i.get("channel"), name=i.get("name"))
        except Exception as e:
            self.show.say(f"Could not resume listening: {e}", "warn")
            self.show.changed()


def warm_up():
    """Run the recogniser once so the first real identification is not slow."""
    import numpy as np
    from engine.features import cens, profile
    from engine.identify import identify
    y = np.random.default_rng(0).normal(0, 0.1, 22050 * 6).astype(np.float32)
    c = cens(y)
    identify(y, [{"song_id": "x", "cens": c, "profile": profile(c)}])
