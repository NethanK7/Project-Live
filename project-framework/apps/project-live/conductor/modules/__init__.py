"""Project Live's features, in start order. Each is a Project Framework Module (project_framework.Module).
A feature with more than one file is a folder: its __init__.py is the Module, the other files are its parts.

    lyrics.py   songs, playlists, Preview / Program, theme, messages, timers
    media.py    images and videos
    sound/      audio inputs and meters        devices.py
    ai/         Listen and Teach               listener.py
    lights/     lighting console               console.py · dmx.py
    pad.py      drone pad switch (the sound is made in the operator window)
    remote/     OSC and the iPad remote         osc.py

To add a feature: write a Module in a new file or folder here and add it to MODULES.
"""
from .ai import AI
from .lights import Lights
from .lyrics import Lyrics
from .media import Media
from .pad import Pad
from .remote import Remote
from .sound import Sound

MODULES = (Lyrics, Media, Sound, AI, Lights, Pad, Remote)
