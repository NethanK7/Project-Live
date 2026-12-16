"""DMX over the network: Art-Net (ArtDmx) and sACN (E1.31) packets."""
import struct


def artnet_packet(universe, data, seq=0):
    """ArtDmx packet: 18-byte header + up to 512 channel values."""
    data = bytes(data)
    if len(data) % 2:
        data += b"\0"
    return (b"Art-Net\0" + struct.pack("<H", 0x5000) + struct.pack(">H", 14)
            + bytes([seq & 0xFF, 0]) + struct.pack("<H", universe & 0x7FFF)
            + struct.pack(">H", len(data)) + data)


def sacn_packet(universe, data, seq=0, cid=b"\0" * 16, name="Project Live"):
    """E1.31 data packet for a full 512-channel universe (638 bytes)."""
    data = bytes(data).ljust(512, b"\0")[:512]
    dmp = (struct.pack(">HB", 0x7000 | 523, 0x02) + bytes([0xA1]) + struct.pack(">HHH", 0, 1, 513)
           + b"\0" + data)
    framing = (struct.pack(">HI", 0x7000 | 600, 2) + name.encode()[:63].ljust(64, b"\0")
               + bytes([100]) + struct.pack(">H", 0) + bytes([seq & 0xFF, 0]) + struct.pack(">H", universe) + dmp)
    return (struct.pack(">HH", 0x0010, 0) + b"ASC-E1.17\0\0\0"
            + struct.pack(">HI", 0x7000 | 622, 4) + cid + framing)
