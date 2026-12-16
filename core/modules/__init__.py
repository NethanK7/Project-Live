"""Engine modules, in start order. To add a feature: subclass Module in a new file and list it here."""
from .ai import AI
from .base import Module
from .lights import Lights
from .lyrics import Lyrics, Media
from .pad import Pad
from .remote import Remote
from .sound import Sound

MODULES = (Lyrics, Media, Sound, AI, Lights, Pad, Remote)

__all__ = ["MODULES", "Module"]
