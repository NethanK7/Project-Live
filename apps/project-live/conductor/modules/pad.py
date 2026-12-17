"""Drone pad: an ambient pad in the song's key. It is synthesised in the operator window (Web Audio);
the engine only keeps whether it is turned on, so every window agrees."""
from project_framework import Module


class Pad(Module):
    id, title, optional = "pad", "Drone pad", True
