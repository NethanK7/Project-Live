"""StateModel: the smallest state holder an App needs. Subclass it, keep your state on it, call changed().

    class Board(StateModel):
        def __init__(self, publish):
            super().__init__(publish, settings="board.json")
            self.score = 0
        def state(self):                  # your part of the state message
            return {"score": self.score}

Every window gets {"type": "state", ...} with your state(), what modules add (providers), the module
switches and the activity log. Module on/off switches are saved to the settings file when given.
"""
import json
import threading
import time
from collections import deque
from pathlib import Path

from .events import Events


class StateModel:
    def __init__(self, publish=lambda msg: None, settings=None):
        self.publish = publish
        self.lock = threading.RLock()
        self.events = Events()
        self.providers = []
        self.log = deque(maxlen=200)
        self.settings_file = Path(settings) if settings else None
        saved = self._read()
        self.modules = {k: bool(v) for k, v in saved.get("modules", {}).items()}

    def _read(self):
        try:
            return json.loads(self.settings_file.read_text()) if self.settings_file else {}
        except (OSError, ValueError):
            return {}

    def state(self):
        """Override: your app's state, merged into every state message."""
        return {}

    def snapshot(self):
        with self.lock:
            out = {"type": "state", "now": time.time(), "log": list(self.log), **self.state()}
        for fn in self.providers:
            out.update(fn())
        return out

    def changed(self):
        self.publish(self.snapshot())

    def say(self, text, kind="info"):
        with self.lock:
            self.log.appendleft({"t": time.strftime("%H:%M:%S"), "text": text, "kind": kind})

    def set_module(self, mid, on):
        with self.lock:
            self.modules[mid] = bool(on)
            if self.settings_file:
                data = self._read()
                data["modules"] = self.modules
                self.settings_file.parent.mkdir(parents=True, exist_ok=True)
                self.settings_file.write_text(json.dumps(data, indent=1))
