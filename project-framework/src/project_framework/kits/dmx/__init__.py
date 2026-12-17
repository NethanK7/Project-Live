"""DMX lighting: fixture profiles, patching and encoding, and output over Art-Net, sACN and USB.

    profiles.py   the fixture library (built-in types and clean_profile for custom ones)
    rig.py        fixtures, free addresses, clashes, defaults, encode(fixture values -> DMX bytes)
    packets.py    Art-Net (ArtDmx, ArtPoll), sACN (E1.31), Enttec DMX USB Pro frames
    outputs.py    one route per universe, Art-Net node discovery, USB port listing
"""
