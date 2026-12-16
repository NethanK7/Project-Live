"""Remote control: OSC over the network (Companion, Stream Deck, TouchOSC, QLab) and the iPad /
phone remote. Who may connect is decided in core/server.py; this module holds their settings."""
import asyncio

from ..osc import OscServer
from .base import Module


class Remote(Module):
    id, title = "remote", "Remote control"

    def __init__(self, app):
        super().__init__(app)
        self.osc = OscServer(self.show, app.dispatch_threadsafe)

    def commands(self):
        return {"osc": self.set_osc, "remote": self.set_remote}

    async def set_osc(self, c):
        self.show.set_osc(c.get("enabled"), c.get("port"))
        await asyncio.to_thread(self.osc.apply, self.show.osc["enabled"], self.show.osc["port"])

    async def set_remote(self, c):
        self.show.set_remote(c.get("enabled"), bool(c.get("renew_pin")))
        for hook in self.app.on_remote_change:          # the server signs out iPads with an old PIN
            await hook()

    def start(self):
        self.osc.apply(self.show.osc["enabled"], self.show.osc["port"])

    def stop(self):
        self.osc.stop()

