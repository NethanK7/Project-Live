"""Conductor: Project Live's App. The show model and every feature module, put together.

    core = Conductor(publish)    publish(msg) sends a message to every window (thread-safe)
    core.start() / core.stop()   on launch and quit
    await core.run(cmd)          from any window, the iPad remote, OSC or the HTTP API
"""
from . import VERSION
from project_framework import App
from .model import songs as songlib
from .model.show import Show
from .modules import MODULES


class Conductor(App):
    def __init__(self, publish):
        show = Show(publish)
        self.session = {}                    # what was running before a crash, read at start
        super().__init__(show, publish, MODULES)
        show.providers.append(lambda: {"version": VERSION, "library_path": str(songlib.base())})

    def start(self):
        self.session = self.show.restore_session() or {}
        self.show.say(f"Project Live {VERSION} · library {songlib.base()}")
        super().start()
