"""The smallest Project Framework app: a counter you can change from any window, with a page.

    uv run python project-framework/examples/hello/app.py      then open http://127.0.0.1:8770
"""
from pathlib import Path

import uvicorn
from project_framework import App, Hub, StateModel, Module, command, create_server, on


class Board(StateModel):
    def __init__(self, publish):
        super().__init__(publish)
        self.count = 0

    def state(self):
        return {"count": self.count}


class Counter(Module):
    id, title = "counter", "Counter"

    @command                         # {"type": "add", "by": 1}
    def add(self, by: int = 1):
        self.show.count += by
        self.app.events.emit("added", by)
        self.show.changed()


class Confetti(Module):
    id, title, optional = "confetti", "Confetti", True          # can be switched off in Settings

    @on("added")
    def cheer(self, by):
        self.show.say(f"+{by}!")


hub = Hub()
core = App(Board(hub.publish), hub.publish, [Counter, Confetti])
web = create_server(core, hub, ui=Path(__file__).parent / "ui", pages={"/": "index.html"}, title="Hello", version="0.1.0")

if __name__ == "__main__":
    uvicorn.run(web, host="127.0.0.1", port=8770, log_level="warning")
