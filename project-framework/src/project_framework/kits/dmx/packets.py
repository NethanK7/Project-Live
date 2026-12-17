"""DMX packets: Art-Net (ArtDmx, ArtPoll), sACN (E1.31) and the Enttec DMX USB Pro serial frame."""
import struct

ARTNET_PORT, SACN_PORT = 6454, 5568
ARTNET = b"Art-Net\0"


def artnet_packet(universe, data, seq=0):
    """ArtDmx: 18-byte header + up to 512 channel values. `universe` is the 15-bit port-address."""
    data = bytes(data)
    if len(data) % 2:
        data += b"\0"
    return (ARTNET + struct.pack("<H", 0x5000) + struct.pack(">H", 14)
            + bytes([seq & 0xFF, 0]) + struct.pack("<H", universe & 0x7FFF)
            + struct.pack(">H", len(data)) + data)


def artpoll_packet():
    """ArtPoll: asks every Art-Net node on the network to answer with an ArtPollReply."""
    return ARTNET + struct.pack("<H", 0x2000) + struct.pack(">H", 14) + bytes([0, 0])


def parse_artpoll_reply(data):
    """An ArtPollReply -> {"ip", "name", "long"}, or None for anything else."""
    if len(data) < 108 or not data.startswith(ARTNET) or struct.unpack("<H", data[8:10])[0] != 0x2100:
        return None
    text = lambda b: b.split(b"\0", 1)[0].decode("latin-1").strip()
    return {"ip": ".".join(str(x) for x in data[10:14]), "name": text(data[26:44]), "long": text(data[44:108])}


def sacn_packet(universe, data, seq=0, cid=b"\0" * 16, name="Project Live", priority=100):
    """E1.31 data packet for a full 512-channel universe (638 bytes)."""
    data = bytes(data).ljust(512, b"\0")[:512]
    dmp = (struct.pack(">HB", 0x7000 | 523, 0x02) + bytes([0xA1]) + struct.pack(">HHH", 0, 1, 513)
           + b"\0" + data)
    framing = (struct.pack(">HI", 0x7000 | 600, 2) + name.encode()[:63].ljust(64, b"\0")
               + bytes([max(0, min(200, priority))]) + struct.pack(">H", 0) + bytes([seq & 0xFF, 0]) + struct.pack(">H", universe) + dmp)
    return (struct.pack(">HH", 0x0010, 0) + b"ASC-E1.17\0\0\0"
            + struct.pack(">HI", 0x7000 | 622, 4) + cid + framing)


def enttec_packet(data):
    """Enttec DMX USB Pro "Output Only Send DMX" (label 6): start code 0 + 512 channels."""
    body = b"\0" + bytes(data).ljust(512, b"\0")[:512]
    return bytes([0x7E, 6]) + struct.pack("<H", len(body)) + body + bytes([0xE7])
