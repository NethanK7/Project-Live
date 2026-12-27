"""Conductor: the Project Live engine. It runs the show: slides, media, screens, sound inputs and lights.

    python -m conductor [--port 8765]

    framework/     the small framework everything is built on: Module, @command, @on, App, Events
    model/         the show state (show.py) and the song library on disk (songs.py)
    modules/       one feature each: lyrics, media, sound, lights, pad, remote
    app.py         Conductor: the model + modules, put together
    server.py      HTTP and WebSockets for the windows, the iPad remote and the HTTP API
"""
VERSION = "0.7.0"
