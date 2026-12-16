"""Lights: a lighting console that follows the song.

    console.py   looks, effects, fixture groups, movers, fades, music reaction
    dmx.py       Art-Net and sACN packets
"""
from ...framework import Module, command, on
from .console import Lights as Console


class Lights(Module):
    id, title, optional = "lights", "Lights", True

    def __init__(self, app):
        super().__init__(app)
        self.console = Console(self.show, app.publish, tempo=lambda: app.listener.tempo)

    def state(self):
        return {"lighting": self.console.state()}

    def start(self):
        self.console.start()

    def stop(self):
        # Stops sending DMX; nodes hold the last frame. No blackout is sent, because turning the module
        # off may mean another desk is taking over the rig.
        self.console.stop()

    @command("light_look")
    def look(self, name: str):
        self.console.set_look(name)

    @command("light_set")
    def set(self, key: str, value):
        self.console.set(key, value)

    @on("section")
    def follow_section(self, section, song_id=None):
        self.console.on_section(section, song_id)

    @on("level")
    def follow_music(self, rms):
        self.console.feed(rms)
