"""A small publish / subscribe bus, so parts of the engine can react to each other without knowing
each other: the show says "section", the lights listen; the listener says "level", the lights listen.

    events.on("section", handler)        handler(*args) runs on every emit
    events.emit("section", "Chorus", song_id)

Handlers run on the emitting thread. A handler that fails is logged and skipped: one feature's bug
never stops a slide change.
"""
import logging

log = logging.getLogger("conductor")


class Events:
    def __init__(self):
        self._handlers = {}

    def on(self, name, handler):
        self._handlers.setdefault(name, []).append(handler)
        return handler

    def emit(self, name, *args):
        for handler in list(self._handlers.get(name, ())):
            try:
                handler(*args)
            except Exception:
                log.exception("Event %r: handler %r failed", name, handler)
