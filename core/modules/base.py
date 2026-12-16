"""The contract every feature of the engine follows.

A module owns a set of commands (the `type` of the messages the windows send), may add keys to the
state message through `show.providers`, and is started and stopped by the app. Optional modules
can be turned off by the operator in Settings › Modules: the app then stops them and refuses
their commands, and the windows hide their pages.
"""


class Module:
    id = ""              # also the key in settings.json "modules" and in the windows' module list
    title = ""
    optional = False     # True: the operator can turn it off

    def __init__(self, app):
        self.app, self.show = app, app.show

    def commands(self):
        """{command type: handler(cmd)}. A handler may be a coroutine function."""
        return {}

    def start(self):
        """On launch (if turned on), or when the operator turns it on."""

    def stop(self):
        """On quit, or when the operator turns it off."""
