"""The building block: a Module is one feature of the app.

    from conductor.framework import Module, command, on

    class Lights(Module):
        id, title, optional = "lights", "Lights", True      # optional: the operator can turn it off

        def __init__(self, app):
            super().__init__(app)
            self.console = Console(...)

        def state(self):                     # added to the state message every window receives
            return {"lighting": self.console.state()}

        @command("light_look")               # handles {"type": "light_look", "name": "Warm"}
        def look(self, name: str):
            self.console.set_look(name)

        @on("section")                       # the show emitted "section" (only while the module is on)
        def follow(self, section, song_id=None):
            ...

        def start(self): ...                 # on launch (if on), or when turned on
        def stop(self): ...                  # on quit, or when turned off

A command handler receives the message's fields as keyword arguments, matched by name. A missing
field without a default is refused with a clear message, and fields annotated int / float / str /
bool are converted. Handlers may be async.
"""


def command(name=None):
    """Mark a method as the handler of command `name` (default: the method's own name)."""
    if callable(name):                       # bare @command
        name._command = name.__name__
        return name

    def mark(fn):
        fn._command = name or fn.__name__
        return fn
    return mark


def on(event):
    """Mark a method as a handler of `event` on the app's event bus."""
    def mark(fn):
        fn._events = (*getattr(fn, "_events", ()), event)
        return fn
    return mark


class Module:
    id = ""              # unique; also the key in settings and in the windows' module list
    title = ""
    optional = False

    def __init__(self, app):
        self.app, self.show = app, app.show

    def state(self):
        """Keys this module adds to every state message."""
        return {}

    def start(self):
        """On launch (if turned on), or when the operator turns it on."""

    def stop(self):
        """On quit, or when the operator turns it off."""
