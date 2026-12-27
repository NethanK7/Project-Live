"""Conductor: the Project Live engine. It listens to the band and conducts the show.

    python -m conductor [--port 8765]

    framework/     the small framework everything is built on: Module, @command, @on, App, Events
    model/         the show state (show.py) and the song library on disk (songs.py)
    modules/       one feature each: lyrics, media, sound, ai, lights, pad, remote
    recognition/   the algorithms: music/ (which song, which key, where) and lyrics.py (from the words)
    app.py         Conductor: the model + listener + modules, put together
    server.py      HTTP and WebSockets for the windows, the iPad remote and the HTTP API
"""
VERSION = "0.7.0"
