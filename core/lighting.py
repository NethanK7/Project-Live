"""Stage lighting.

A "look" is a set of colours spread across the fixtures. The engine fades
from one look to the next, makes the brightness move with the music, and
sends the result 40 times a second as DMX over the network:

    Art-Net  UDP port 6454     sACN (E1.31)  UDP port 5568

The current colours are also published to the app, which draws them as a
virtual rig, so everything can be demonstrated with no hardware at all.
"""
import json
import socket
import struct
import threading
import time
import uuid

import numpy as np

from . import songs as songlib

FPS = 40
FLASH_GAP = 1 / 3             # at most 3 flashes a second (photosensitive epilepsy guidance, e.g. Ofcom/WCAG)
ARTNET_PORT, SACN_PORT = 6454, 5568

LOOKS = [
    {"name": "Ambient", "colors": ["#16245c", "#2a1a5e"], "level": 0.45},
    {"name": "Cool", "colors": ["#1e56ff", "#19c3ff"], "level": 0.80},
    {"name": "Warm", "colors": ["#ff8a1e", "#ffc44d"], "level": 0.85},
    {"name": "Worship", "colors": ["#7a2cff", "#ff2ca8"], "level": 0.90},
    {"name": "Bright", "colors": ["#fff1d6", "#ffd27a"], "level": 1.00},
    {"name": "Red", "colors": ["#ff1e1e", "#ff5a1e"], "level": 0.90},
    {"name": "Blackout", "colors": ["#000000"], "level": 0.0},
]
CHANNELS = {"rgb": 3, "drgb": 4, "rgbw": 4}      # channels per fixture
DEFAULT = {
    "rig": {"count": 8, "start": 1, "type": "rgb"},
    "output": {"protocol": "off", "host": "127.0.0.1", "universe": 0},
    "master": 1.0,          # overall brightness 0..1
    "reactive": 0.5,        # how much the brightness moves with the music 0..1
    "follow": True,         # change look when the section on Program changes
    "fade": 1.5,            # seconds to fade between looks
    "map": {"verse": "Cool", "chorus": "Bright", "bridge": "Worship", "other": "Ambient"},
}


def section_kind(name):
    n = (name or "").lower()
    for kind in ("chorus", "bridge", "verse"):
        if kind in n and not n.startswith("pre"):
            return kind
    return "verse" if n.startswith("pre") else "other"


def hex_rgb(h):
    return [int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]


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


class Lights:
    def __init__(self, show, publish=lambda msg: None):
        self.show, self.publish = show, publish
        self.lock = threading.RLock()
        p = self._path()
        saved = json.loads(p.read_text()) if p.exists() else {}
        self.cfg = {**DEFAULT, **{k: v for k, v in saved.items() if k in DEFAULT}}
        for k in ("rig", "output", "map"):
            self.cfg[k] = {**DEFAULT[k], **self.cfg[k]}
        self.look = "Ambient"
        n = self.cfg["rig"]["count"]
        self.cur = np.zeros((n, 3))
        self.target = self._look_array("Ambient")
        self.energy, self.pulse, self.avg, self.peak, self.fed = 0.0, 0.0, 0.0, 1e-3, 0.0
        self.last_flash = 0.0
        self.seq, self.sent, self.error = 0, 0, ""
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        self.cid = uuid.uuid4().bytes
        self.ports = {"artnet": ARTNET_PORT, "sacn": SACN_PORT}
        self._stop = threading.Event()
        self._last_pub = None

    @staticmethod
    def _path():
        return songlib.SONG_DIR.parent / "lighting.json"

    def _save(self):
        self._path().write_text(json.dumps(self.cfg, indent=2))

    # ---- looks ----------------------------------------------------------
    def _look_array(self, name):
        look = next((l for l in LOOKS if l["name"] == name), LOOKS[0])
        cols = [hex_rgb(c) for c in look["colors"]]
        n = self.cfg["rig"]["count"]
        return np.array([cols[i % len(cols)] for i in range(n)]) * look["level"]

    def set_look(self, name, by="operator"):
        with self.lock:
            if name not in [l["name"] for l in LOOKS] or name == self.look:
                return
            self.look, self.target = name, self._look_array(name)
        if by == "section":
            self.show.say(f"Lights: {name}", "light")
        self.show.changed()

    def on_section(self, section):
        """Called when the slide on Program changes."""
        if self.cfg["follow"] and section:
            kind, was = section_kind(section), self.look
            self.set_look(self.cfg["map"][kind], by="section")
            if kind == "chorus" and self.look != was:
                self._flash()                             # the band lifts into the chorus: hit it

    def _flash(self):
        now = time.monotonic()
        if now - self.last_flash >= FLASH_GAP:
            self.pulse, self.last_flash = 1.0, now

    # ---- settings -------------------------------------------------------
    def set(self, key, value):
        with self.lock:
            if key in ("master", "reactive"):
                self.cfg[key] = min(1.0, max(0.0, float(value)))
            elif key == "follow":
                self.cfg[key] = bool(value)
            elif key == "map" and value.get("kind") in self.cfg["map"] and value.get("look") in [l["name"] for l in LOOKS]:
                self.cfg["map"][value["kind"]] = value["look"]
            elif key == "rig":
                t = value.get("type", "rgb")
                ch = CHANNELS.get(t, 3)
                count = min(64, max(1, int(value.get("count", 8))))
                start = min(512 - count * ch + 1, max(1, int(value.get("start", 1))))
                self.cfg["rig"] = {"count": count, "start": start, "type": t if t in CHANNELS else "rgb"}
                self.cur = np.zeros((count, 3))
                self.target = self._look_array(self.look)
            elif key == "output":
                proto = value.get("protocol", "off")
                self.cfg["output"] = {"protocol": proto if proto in ("off", "artnet", "sacn") else "off",
                                      "host": str(value.get("host", "127.0.0.1")).strip() or "127.0.0.1",
                                      "universe": min(32767, max(0, int(value.get("universe", 0))))}
                self.error = ""
            else:
                return
            self._save()
        self.show.changed()

    def state(self):
        with self.lock:
            return {**self.cfg, "look": self.look, "error": self.error,
                    "looks": [{"name": l["name"], "colors": l["colors"]} for l in LOOKS],
                    "rgb": self._rgb8()}

    # ---- music ----------------------------------------------------------
    def feed(self, rms):
        """One audio block's loudness (about 11 times a second)."""
        self.fed = time.monotonic()
        self.peak = max(rms, self.peak * 0.999, 1e-3)
        level = min(1.0, rms / self.peak)
        self.energy += (level - self.energy) * (0.6 if level > self.energy else 0.15)   # fast up, slow down
        if rms > 0.004 and rms > self.avg * 1.35:
            self._flash()                                 # a hit: drum, strum, entry
        self.avg += (rms - self.avg) * 0.25

    # ---- engine ---------------------------------------------------------
    def tick(self, dt):
        """Advance the fade by dt seconds and return the colours to output (n, 3) in 0..1."""
        with self.lock:
            step = dt / max(0.05, self.cfg["fade"])
            self.cur += np.clip(self.target - self.cur, -step, step)
            self.pulse *= float(np.exp(-dt / 0.18))
            depth = self.cfg["reactive"] if time.monotonic() - self.fed < 1.0 else 0.0   # no audio: steady
            move = (1.0 - depth) + depth * min(1.0, 0.6 * self.energy + 0.5 * self.pulse)
            self.out = np.clip(self.cur * self.cfg["master"] * move, 0.0, 1.0)
            return self.out

    def _rgb8(self):
        out = getattr(self, "out", self.cur)
        return (out * 255).round().astype(int).tolist()

    def dmx(self):
        """The 512-channel universe for the current colours."""
        with self.lock:
            rig, buf = self.cfg["rig"], bytearray(512)
            ch = CHANNELS[rig["type"]]
            for i, (r, g, b) in enumerate(self._rgb8()):
                a = rig["start"] - 1 + i * ch
                if a + ch > 512:
                    break
                buf[a:a + ch] = {"rgb": (r, g, b), "drgb": (255, r, g, b), "rgbw": (r, g, b, 0)}[rig["type"]]
            return bytes(buf)

    def send(self):
        out = self.cfg["output"]
        if out["protocol"] == "off":
            return
        self.seq = self.seq % 255 + 1
        try:
            if out["protocol"] == "artnet":
                pkt = artnet_packet(out["universe"], self.dmx(), self.seq)
            else:
                pkt = sacn_packet(max(1, out["universe"]), self.dmx(), self.seq, self.cid)
            self.sock.sendto(pkt, (out["host"], self.ports[out["protocol"]]))
            self.sent += 1
            if self.error:
                self.error = ""
                self.show.changed()
        except OSError as e:
            if not self.error:
                self.error = f"Cannot send to {out['host']}: {e.strerror or e}"
                self.show.changed()

    def start(self):
        threading.Thread(target=self._run, daemon=True).start()

    def stop(self):
        self._stop.set()

    def _run(self):
        last, n = time.monotonic(), 0
        while not self._stop.wait(1.0 / FPS):
            now = time.monotonic()
            self.tick(now - last)
            last = now
            self.send()
            n += 1
            if n % 4 == 0:                                # 10 times a second to the app
                rgb = self._rgb8()
                if rgb != self._last_pub:
                    self._last_pub = rgb
                    self.publish({"type": "lights", "rgb": rgb})
