"""Sound: audio inputs (microphones, interfaces, demo files) and their level meters.

While nothing is listening or recording, the selected microphone stays open in "monitor" mode so
its meter moves. The AI module uses the same listener to follow the band.
"""
import asyncio
import os
import threading

from ..audio import list_inputs
from .base import Module


class Sound(Module):
    id, title = "sound", "Sound"

    def __init__(self, app):
        super().__init__(app)
        self.listener = app.listener
        self.listener.on_idle = lambda: threading.Thread(target=self.ensure_monitor, daemon=True).start()

    def commands(self):
        return {
            "devices_refresh": self.refresh,
            "input_select": self._input(lambda c: self.show.select_input(c["source"], c.get("device"), c.get("path"), c.get("channel"))),
            "input_add": self._input(lambda c: self.show.add_file(c["path"])),
            "input_remove": self._input(lambda c: self.show.remove_file(c["path"])),
        }

    def start(self):
        s = self.show
        s.devices = list_inputs()
        default = next((d for d in s.devices if d["default"]), None)
        s.input = {"source": "mic", "device": default["id"] if default else None, "channel": None,
                   "name": default["name"] if default else None}
        i = (self.app.session or {}).get("input") or {}
        if i.get("source") == "file" and i.get("path") in s.files:      # back on the same input after a crash
            s.input = i
        elif i.get("source") == "mic":
            d = next((d for d in s.devices if d["name"] == i.get("name")), None)
            if d:
                s.input = {**i, "device": d["id"]}
        threading.Thread(target=self.ensure_monitor, daemon=True).start()

    def stop(self):
        self.listener.stop()

    def _input(self, change):
        async def run(c):
            if self.show.audio["mode"] != "idle":
                raise ValueError("Stop recording or listening before changing the input")
            change(c)
            await asyncio.to_thread(self.ensure_monitor)
        return run

    async def refresh(self, c):
        if self.show.audio["mode"] != "idle":
            raise ValueError("Stop recording or listening before re-scanning audio devices")
        await asyncio.to_thread(self.listener.stop)
        self.show.devices = await asyncio.to_thread(list_inputs, True)
        self.show.changed()
        await asyncio.to_thread(self.ensure_monitor)

    def ensure_monitor(self):
        """Keep the selected microphone open for its meter. PL_NO_MONITOR=1 turns this off."""
        if os.environ.get("PL_NO_MONITOR"):
            return
        s, li = self.show, self.listener
        with li._ctl:
            if li.mode in ("record", "listen"):
                return
            if s.input["source"] != "mic":
                return li.stop()
            try:
                li.start("monitor", "mic", s.input.get("device"), channel=s.input.get("channel"), name=s.input.get("name"))
            except Exception as e:
                s.say(f"Could not open the input: {e}", "warn")
                s.changed()
