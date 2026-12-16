"""Lights: the lighting console (looks, effects, fixture groups, Art-Net / sACN output).
The engine itself is core/lighting.py; this module plugs it into the show and the listener."""
from ..lighting import Lights as Console
from .base import Module


class Lights(Module):
    id, title, optional = "lights", "Lights", True

    def __init__(self, app):
        super().__init__(app)
        self.console = Console(self.show, app.publish, tempo=lambda: app.listener.tempo)
        self.show.providers["lighting"] = self.console.state

    def commands(self):
        return {
            "light_look": lambda c: self.console.set_look(c["name"]),
            "light_set": lambda c: self.console.set(c["key"], c["value"]),
        }

    def start(self):
        self.show.on_section = self.console.on_section       # looks follow the song's sections
        self.app.listener.on_level = self.console.feed        # and react to the music
        self.console.start()

    def stop(self):
        # Stops sending DMX; nodes hold the last frame. No blackout is sent, because turning the module
        # off may mean another desk is taking over the rig.
        self.show.on_section = None
        self.app.listener.on_level = None
        self.console.stop()
