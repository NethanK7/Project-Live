"""AI: listens to the band, recognises the song and follows the slides (Listen), and learns a song's
music from one recording (Teach). Turned off, Project Live is a manual presenter.

    listener.py   audio in -> music recogniser + lyric recogniser -> show.ai_slide()
"""
import asyncio
import threading

from project_framework import Module, command
from ...recognition.music.features import cens, profile
from ...recognition.music.identify import identify


class AI(Module):
    id, title, optional = "ai", "AI", True

    def start(self):
        threading.Thread(target=warm_up, daemon=True).start()
        if self.app.session.pop("listening", False):          # it was following the band before a crash
            threading.Thread(target=self._resume, daemon=True).start()

    def stop(self):
        if self.app.listener.mode in ("listen", "record"):
            self.app.listener.stop()                           # the Sound module goes back to metering

    # ---- commands ----
    @command
    async def listen_start(self, song=None):
        await self._start("listen", song)

    @command
    async def record_start(self, song=None):
        await self._start("record", song)

    @command
    async def audio_stop(self):
        await asyncio.to_thread(self.app.listener.stop)

    @command
    def ai(self, key: str, value):
        self.show.set_ai(key, value)

    @command
    def forget(self, song: str):
        self.show.forget(song)

    # ---- helpers ----
    def _start(self, mode, song):
        i = self.show.input                                    # always the input selected on the Sound page
        return asyncio.to_thread(self.app.listener.start, mode, i["source"], i.get("device"), i.get("path"), song,
                                 channel=i.get("channel"), name=i.get("name"))

    def _resume(self):
        i = self.show.input
        try:
            self.app.listener.start("listen", i["source"], i.get("device"), i.get("path"), channel=i.get("channel"), name=i.get("name"))
        except Exception as e:
            self.show.say(f"Could not resume listening: {e}", "warn")
            self.show.changed()


def warm_up():
    """Run the recogniser once so the first real identification is not slow."""
    import numpy as np
    y = np.random.default_rng(0).normal(0, 0.1, 22050 * 6).astype(np.float32)
    c = cens(y)
    identify(y, [{"song_id": "x", "cens": c, "profile": profile(c)}])
