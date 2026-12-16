"""Drone pad: an ambient pad in the song's key, played by the operator window."""
from .base import Module


class Pad(Module):
    """The drone pad is synthesised in the operator window (Web Audio); the engine only keeps
    whether it is turned on, so every window agrees."""
    id, title, optional = "pad", "Drone pad", True
