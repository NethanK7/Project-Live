"""The framework the engine is built on. Small and general: it knows nothing about songs or lights.

    Module      one feature: commands, state, start / stop          (module.py)
    command     decorator: this method handles a command type
    on          decorator: this method reacts to an event
    App         holds the model and modules, routes commands         (app.py)
    Events      publish / subscribe between features                  (events.py)
"""
from .app import App
from .events import Events
from .module import Module, command, on

__all__ = ["App", "Events", "Module", "command", "on"]
