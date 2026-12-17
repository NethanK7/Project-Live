"""Sound: audio inputs (microphones, interfaces, demo files) and their level meters.

While nothing is listening or recording, the selected microphone stays open in "monitor" mode so its
meter moves. The AI module uses the same listener (app.listener) to follow the band.

    devices.py   finding inputs, reading a microphone or an audio file in blocks
"""
import asyncio
import os
import threading

from project_framework import Module, command, on
from .devices import list_inputs


class Sound(Module):
    id, title = "sound", "Sound"

    def start(self):
        s = self.show
        s.devices = list_inputs()
        default = next((d for d in s.devices if d["default"]), None)
        s.input = {"source": "mic", "device": default["id"] if default else None, "channel": None,
                   "name": default["name"] if default else None}
        before = self.app.session.get("input") or {}          # back on the same input after a crash
        if before.get("source") == "file" and before.get("path") in s.files:
            s.input = before
        elif before.get("source") == "mic":
            d = next((d for d in s.devices if d["name"] == before.get("name")), None)
            if d:
                s.input = {**before, "device": d["id"]}
        self._monitor_soon()

    def stop(self):
        self.app.listener.stop()

    # ---- commands ----
    @command
    async def input_select(self, source: str, device=None, path=None, channel=None):
        await self._change(lambda: self.show.select_input(source, device, path, channel))

    @command
    async def input_add(self, path: str):
        await self._change(lambda: self.show.add_file(path))

    @command
    async def input_remove(self, path: str):
        await self._change(lambda: self.show.remove_file(path))

    @command
    async def devices_refresh(self):
        self._idle_or_refuse("re-scanning audio devices")
        await asyncio.to_thread(self.app.listener.stop)
        self.show.devices = await asyncio.to_thread(list_inputs, True)
        self.show.changed()
        await asyncio.to_thread(self.ensure_monitor)

    # ---- metering ----
    @on("idle")
    def _monitor_soon(self):
        """Listening or recording ended (or the app started): meter the input again."""
        threading.Thread(target=self.ensure_monitor, daemon=True).start()

    def ensure_monitor(self):
        """Keep the selected microphone open for its meter. PL_NO_MONITOR=1 turns this off."""
        if os.environ.get("PL_NO_MONITOR"):
            return
        s, li = self.show, self.app.listener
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

    async def _change(self, change):
        self._idle_or_refuse("changing the input")
        change()
        await asyncio.to_thread(self.ensure_monitor)

    def _idle_or_refuse(self, what):
        if self.show.audio["mode"] != "idle":
            raise ValueError(f"Stop recording or listening before {what}")
