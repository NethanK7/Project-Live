"""DMX packets: Art-Net (ArtDmx, ArtPoll, RDM over ArtTodRequest/ArtTodData/ArtRdm), RDM (E1.20), sACN (E1.31) and the Enttec DMX USB Pro serial frame."""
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


def _op(data):
    return struct.unpack("<H", data[8:10])[0] if len(data) >= 10 and data.startswith(ARTNET) else None


def parse_artpoll_reply(data):
    """An ArtPollReply -> {"ip", "name", "long", "ports", "mac"}, or None for anything else.
    "ports" are the port-addresses the node outputs DMX on (empty if the reply is too short to say)."""
    if len(data) < 108 or _op(data) != 0x2100:
        return None
    text = lambda b: b.split(b"\0", 1)[0].decode("latin-1").strip()
    ports, mac = [], ""
    if len(data) >= 207:
        base = (data[18] & 0x7F) << 8 | (data[19] & 0x0F) << 4
        ports = [base | (data[190 + i] & 0x0F) for i in range(4) if data[174 + i] & 0x80]   # PortTypes bit 7: DMX out
        mac = ":".join(f"{b:02x}" for b in data[201:207])
    return {"ip": ".".join(str(x) for x in data[10:14]), "name": text(data[26:44]), "long": text(data[44:108]),
            "ports": ports, "mac": mac}


# ---- RDM over Art-Net ---------------------------------------------------------------------------
DEVICE_INFO, DEVICE_MODEL_DESCRIPTION, MANUFACTURER_LABEL, DEVICE_LABEL = 0x0060, 0x0080, 0x0081, 0x0082


def _art(op, net, last, tail=b"", ver=0):
    """The 24-byte header ArtTodRequest and ArtRdm share: ID, OpCode, ProtVer, RdmVer/Filler, spare, Net, Command (0), then
    AdCount (ArtTodRequest) or Address (ArtRdm)."""
    return ARTNET + struct.pack("<H", op) + struct.pack(">H", 14) + bytes([ver]) + bytes(8) + bytes([net & 0x7F, 0, last]) + tail


def arttodrequest_packet(port_addresses):
    """ArtTodRequest: asks a node for the RDM UIDs it has found (TodFull). All port-addresses must share one Net."""
    low = bytes(a & 0xFF for a in port_addresses[:32])
    return _art(0x8000, port_addresses[0] >> 8 if port_addresses else 0, len(low), low.ljust(32, b"\0"))


def _uid(b):
    m, d = struct.unpack(">HI", b)
    return f"{m:04X}:{d:08X}"


def parse_arttoddata(data):
    """An ArtTodData -> {"address": 15-bit port-address, "uids": ["MMMM:DDDDDDDD", ...]}, or None."""
    if len(data) < 28 or _op(data) != 0x8100:
        return None
    n = data[27]
    if len(data) < 28 + 6 * n:
        return None
    return {"address": (data[21] & 0x7F) << 8 | data[23], "uids": [_uid(data[28 + 6 * i:34 + 6 * i]) for i in range(n)]}


def artrdm_packet(port_address, rdm_bytes):
    """ArtRdm carrying one RDM message. Art-Net sends it without the 0xCC start code."""
    return _art(0x8300, port_address >> 8, port_address & 0xFF, bytes(rdm_bytes)[1:], ver=1)


def parse_artrdm(data):
    """An ArtRdm -> the RDM message inside it (from the 0xCC start code), or None."""
    if len(data) < 26 or _op(data) != 0x8300:
        return None
    return b"\xCC" + data[24:]


def _uid_bytes(uid):
    m, d = uid.split(":")
    return struct.pack(">HI", int(m, 16), int(d, 16))


def rdm_get(dest_uid, src_uid, pid, tn=0):
    """An RDM GET_COMMAND for one PID to sub-device 0, with its checksum (E1.20)."""
    msg = (bytes([0xCC, 0x01, 24]) + _uid_bytes(dest_uid) + _uid_bytes(src_uid)
           + bytes([tn & 0xFF, 1, 0]) + struct.pack(">HBHB", 0, 0x20, pid, 0))
    return msg + struct.pack(">H", sum(msg) & 0xFFFF)


def parse_rdm_response(rdm):
    """An RDM *_COMMAND_RESPONSE -> {"uid" (the sender), "pid", "ack", "data"}, or None if it is
    short, not a response, or fails its checksum."""
    if len(rdm) < 26 or rdm[0] != 0xCC or rdm[1] != 0x01:
        return None
    n = rdm[2]
    if n < 24 or len(rdm) < n + 2 or rdm[23] != n - 24 or rdm[20] not in (0x11, 0x21, 0x31):
        return None
    if sum(rdm[:n]) & 0xFFFF != struct.unpack(">H", rdm[n:n + 2])[0]:
        return None
    return {"uid": _uid(rdm[9:15]), "pid": struct.unpack(">H", rdm[21:23])[0], "ack": rdm[16] == 0, "data": bytes(rdm[24:n])}


def parse_device_info(data):
    """DEVICE_INFO parameter data (E1.20 section 10.5.1, 19 bytes) -> the patch facts, or None.
    "start" is None for a fixture with no DMX footprint (0xFFFF)."""
    if len(data) < 19:
        return None
    _, model, cat, _, foot, cur, count, start, subs, sensors = struct.unpack(">HHHIHBBHHB", data[:19])
    return {"model_id": model, "category": cat, "footprint": foot, "personality": [cur, count],
            "start": None if start == 0xFFFF else start, "sub_devices": subs, "sensors": sensors}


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
