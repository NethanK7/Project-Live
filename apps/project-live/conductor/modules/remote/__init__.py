"""Remote control: OSC over the network (Companion, Stream Deck, TouchOSC, QLab) and the iPad / phone
remote's settings. Who may connect is decided in conductor/server.py.

    osc.py   OSC server and message parsing
"""
import asyncio

from project_framework import Module, command
from .osc import OscServer


class Remote(Module):
    id, title = "remote", "Remote control"

    def __init__(self, app):
        super().__init__(app)
        self.osc = OscServer(self.show, app.run_threadsafe)

    def start(self):
        self.osc.apply(self.show.osc["enabled"], self.show.osc["port"])

    def stop(self):
        self.osc.stop()

    @command("osc")
    async def set_osc(self, enabled=None, port=None):
        self.show.set_osc(enabled, port)
        await asyncio.to_thread(self.osc.apply, self.show.osc["enabled"], self.show.osc["port"])

    @command("remote")
    def set_remote(self, enabled=None, renew_pin: bool = False):
        self.show.set_remote(enabled, renew_pin)
        self.app.events.emit("remote")                # the server signs out iPads with an old PIN
