"""Sound: audio inputs (microphones, interfaces, audio files) and their level meters.

The selected microphone stays open (input.py) so its meter moves and the lights hear the band
(show events "level" and "audio").

    devices.py   finding inputs, reading a microphone or an audio file in blocks
    input.py     AudioInput: the open input, its meter and reconnecting a lost interface
"""
import asyncio
import os
import threading

from project_framework import Module, command
from .devices import list_inputs
from .input import AudioInput


class Sound(Module):
    id, title = "sound", "Sound"

    def __init__(self, app):
        super().__init__(app)
        self.audio_in = AudioInput(self.show)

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
        threading.Thread(target=self.ensure_monitor, daemon=True).start()

    def stop(self):
        self.audio_in.stop()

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
        await asyncio.to_thread(self.audio_in.stop)
        self.show.devices = await asyncio.to_thread(list_inputs, True)
        self.show.changed()
        await asyncio.to_thread(self.ensure_monitor)

    # ---- metering ----
    def ensure_monitor(self):
        """Keep the selected microphone open for its meter and the lights. PL_NO_MONITOR=1 turns this off."""
        if os.environ.get("PL_NO_MONITOR"):
            return
        s = self.show
        if s.input["source"] != "mic":
            return self.audio_in.stop()
        try:
            self.audio_in.start(s.input.get("device"), s.input.get("channel"), s.input.get("name"))
        except Exception as e:
            s.say(f"Could not open the input: {e}", "warn")
            s.changed()

    async def _change(self, change):
        change()
        await asyncio.to_thread(self.ensure_monitor)
