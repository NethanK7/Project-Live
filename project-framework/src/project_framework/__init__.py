"""Project Framework: a small framework for live-show apps.

Engine (Python)
    Module, command, on   one feature: its commands, its events, its state      module.py
    App                   holds the model and the modules, routes commands     app.py
    StateModel            a ready-made state holder (state, log, module switches)  model.py
    Events                publish / subscribe between features                  events.py
    Hub, create_server    the WebSocket engine and HTTP front door              server.py
    Access, PinGuard      who may connect                                        server.py

Window (JavaScript, served at /framework/)
    core.js    the module registry, engine state, actions, shortcuts, dialogs
    kit.js     patch() renderer and HTML builders          shell.js   top bar, page bar, Settings, ⌘K
    app.css    the design system                            ws.js      the WebSocket with reconnects

Kits (optional, import what you need)
    kits.dmx     fixture profiles, patching, DMX encoding, Art-Net / sACN / USB DMX output
    kits.audio   music analysis: beats, sections, energy, stems; live hit detection per stem
"""
from .app import App
from .events import Events
from .model import StateModel
from .module import Module, command, on
from .server import Access, Hub, PinGuard, create_server

__version__ = "0.1.0"
__all__ = ["App", "Events", "StateModel", "Module", "command", "on", "Hub", "create_server", "Access", "PinGuard"]
