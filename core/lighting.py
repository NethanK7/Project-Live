"""Stage lighting: a small lighting console.

Fixtures are patched in groups (wash, movers, a dimmer line...), each group a
run of identical fixtures at a DMX address in a universe. A "look" is a
palette spread across the fixtures plus an effect (chase, wave, pulse,
rainbow, sparkle, strobe, circle for moving heads) that runs at a speed in
beats, locked to the tempo the listener hears. Looks are the operator's own:
make, edit and delete them; the built-in ones are only a starting set.

The engine fades from one look to the next, follows the song's sections (one
map for every song, overridable per song), makes the brightness move with the
music, and sends 40 frames a second as DMX over the network:

    Art-Net  UDP port 6454     sACN (E1.31)  UDP port 5568

Live controls: master, blackout, flash. The colours are also published to the
app, which draws them as a virtual rig, so everything works with no hardware.
"""
import colorsys
import json
import math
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

FX = ("static", "chase", "wave", "pulse", "rainbow", "sparkle", "strobe", "circle")
LOOKS = [
    {"name": "Ambient", "colors": ["#16245c", "#2a1a5e"], "level": 0.45, "fx": "wave", "speed": 0.25},
    {"name": "Cool", "colors": ["#1e56ff", "#19c3ff"], "level": 0.80},
    {"name": "Warm", "colors": ["#ff8a1e", "#ffc44d"], "level": 0.85},
    {"name": "Worship", "colors": ["#7a2cff", "#ff2ca8"], "level": 0.90, "fx": "wave", "speed": 0.5},
    {"name": "Bright", "colors": ["#fff1d6", "#ffd27a"], "level": 1.00},
    {"name": "Red", "colors": ["#ff1e1e", "#ff5a1e"], "level": 0.90},
    {"name": "Chase", "colors": ["#19c3ff", "#7a2cff"], "level": 1.00, "fx": "chase", "speed": 1.0},
    {"name": "Party", "colors": ["#ff2ca8"], "level": 1.00, "fx": "rainbow", "speed": 0.25},
    {"name": "Pulse", "colors": ["#ff1e1e", "#ff8a1e"], "level": 1.00, "fx": "pulse", "speed": 1.0},
    {"name": "Blackout", "colors": ["#000000"], "level": 0.0},
]
# channels per fixture; "mover" = pan, tilt, dimmer, red, green, blue
CHANNELS = {"rgb": 3, "drgb": 4, "rgbw": 4, "rgba": 4, "dimmer": 1, "mover": 6}
DEFAULT_GROUP = {"name": "Wash", "count": 8, "start": 1, "type": "rgb", "universe": 0}
DEFAULT = {
    "groups": [DEFAULT_GROUP],
    "looks": LOOKS,
    "output": {"protocol": "off", "host": "127.0.0.1", "universe": 0},
    "master": 1.0,          # overall brightness 0..1
    "reactive": 0.5,        # how much the brightness moves with the music 0..1
    "follow": True,         # change look when the section on Program changes
    "fade": 1.5,            # seconds to fade between looks
    "beat_sync": True,      # effects run in beats of the tempo the listener hears
    "map": {"verse": "Cool", "chorus": "Bright", "bridge": "Worship", "other": "Ambient"},
    "song_map": {},         # song id -> {kind: look}, overrides "map" for that song
}


def section_kind(name):
    n = (name or "").lower()
    for kind in ("chorus", "bridge", "verse"):
        if kind in n and not n.startswith("pre"):
            return kind
    return "verse" if n.startswith("pre") else "other"


def hex_rgb(h):
    return [int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]


def _hex_ok(h):
    return isinstance(h, str) and len(h) == 7 and h[0] == "#" and all(c in "0123456789abcdefABCDEF" for c in h[1:])


def _clamp(v, lo, hi, default):
    try:
        return min(hi, max(lo, float(v)))
    except (TypeError, ValueError):
        return default


def clean_look(l):
    """A look from the app, made safe to store (None if unusable)."""
    name = str(l.get("name", "")).strip()[:32]
    cols = [c.lower() for c in l.get("colors", []) if _hex_ok(c)][:8]
    if not name or not cols:
        return None
    out = {"name": name, "colors": cols, "level": _clamp(l.get("level"), 0, 1, 1.0)}
    if l.get("fx", "static") in FX and l.get("fx", "static") != "static":
        out["fx"] = l["fx"]
    out["speed"] = _clamp(l.get("speed"), 0.05, 4.0, 1.0)
    if isinstance(l.get("pos"), (list, tuple)) and len(l["pos"]) == 2:
        out["pos"] = [_clamp(l["pos"][0], 0, 1, 0.5), _clamp(l["pos"][1], 0, 1, 0.5)]
    return out


def clean_group(g, i=0):
    t = g.get("type", "rgb")
    t = t if t in CHANNELS else "rgb"
    count = int(_clamp(g.get("count", 8), 1, 128, 8))
    ch = CHANNELS[t]
    start = int(_clamp(g.get("start", 1), 1, max(1, 512 - count * ch + 1), 1))
    return {"name": str(g.get("name") or f"Group {i + 1}").strip()[:24], "type": t, "count": count, "start": start,
            "universe": int(_clamp(g.get("universe", 0), 0, 15, 0))}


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
    def __init__(self, show, publish=lambda msg: None, tempo=lambda: None):
        self.show, self.publish, self.tempo = show, publish, tempo
        self.lock = threading.RLock()
        p = self._path()
        saved = json.loads(p.read_text()) if p.exists() else {}
        if "rig" in saved and "groups" not in saved:          # settings from before groups
            saved["groups"] = [{**DEFAULT_GROUP, **saved["rig"]}]
        self.cfg = json.loads(json.dumps({**DEFAULT, **{k: v for k, v in saved.items() if k in DEFAULT}}))   # deep copy
        for k in ("output", "map"):
            self.cfg[k] = {**DEFAULT[k], **self.cfg[k]}
        self.cfg["groups"] = [clean_group(g, i) for i, g in enumerate(self.cfg["groups"])] or [dict(DEFAULT_GROUP)]
        self.cfg["looks"] = [l for l in map(clean_look, self.cfg["looks"]) if l] or [clean_look(l) for l in LOOKS]
        self.look = "Ambient" if self._find("Ambient") else self.cfg["looks"][0]["name"]
        self.blackout = False
        self._resize()
        self.energy, self.pulse, self.avg, self.peak, self.fed = 0.0, 0.0, 0.0, 1e-3, 0.0
        self.last_flash, self.phase, self.spark = 0.0, 0.0, None
        self.seq, self.sent, self.error = 0, 0, ""
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        self.cid = uuid.uuid4().bytes
        self.ports = {"artnet": ARTNET_PORT, "sacn": SACN_PORT}
        self._stop = threading.Event()
        self._last_pub = None
        self._dirty = 0.0

    @staticmethod
    def _path():
        return songlib.SONG_DIR.parent / "lighting.json"

    def _save(self):
        self._path().write_text(json.dumps(self.cfg, indent=2))

    @property
    def n(self):
        return sum(g["count"] for g in self.cfg["groups"])

    def _resize(self):
        n = self.n
        self.cur = np.zeros((n, 3))
        self.out = np.zeros((n, 3))
        self.pos = np.full((n, 2), 0.5)              # pan, tilt of every fixture (only movers use it)
        self.target = self._look_array(self.look)
        self.spark = np.zeros(n)

    # ---- looks ----------------------------------------------------------
    def _find(self, name):
        return next((l for l in self.cfg["looks"] if l["name"] == name), None)

    def _look_array(self, name):
        look = self._find(name) or self.cfg["looks"][0]
        cols = [hex_rgb(c) for c in look["colors"]]
        return np.array([cols[i % len(cols)] for i in range(self.n)]) * look["level"]

    def set_look(self, name, by="operator"):
        with self.lock:
            if not self._find(name) or name == self.look:
                return
            self.look, self.target = name, self._look_array(name)
        if by == "section":
            self.show.say(f"Lights: {name}", "light")
        self.show.changed()

    def on_section(self, section, song_id=None):
        """Called when the slide on Program changes."""
        if self.cfg["follow"] and section:
            kind, was = section_kind(section), self.look
            look = self.cfg["song_map"].get(song_id, {}).get(kind) or self.cfg["map"][kind]
            self.set_look(look, by="section")
            if kind == "chorus" and self.look != was:
                self._flash()                             # the band lifts into the chorus: hit it

    def _flash(self):
        now = time.monotonic()
        if now - self.last_flash >= FLASH_GAP:
            self.pulse, self.last_flash = 1.0, now

    # ---- settings -------------------------------------------------------
    def set(self, key, value):
        with self.lock:
            cfg = self.cfg
            names = [l["name"] for l in cfg["looks"]]
            if key in ("master", "reactive"):
                cfg[key] = _clamp(value, 0, 1, cfg[key])
            elif key == "fade":
                cfg[key] = _clamp(value, 0, 20, cfg[key])
            elif key in ("follow", "beat_sync"):
                cfg[key] = bool(value)
            elif key == "blackout":                       # live: not saved
                self.blackout = bool(value)
                self.show.changed()
                return
            elif key == "flash":
                self._flash()
                return
            elif key == "map" and value.get("kind") in cfg["map"] and value.get("look") in names:
                cfg["map"][value["kind"]] = value["look"]
            elif key == "song_map" and value.get("kind") in DEFAULT["map"] and value.get("song"):
                m = cfg["song_map"].setdefault(str(value["song"]), {})
                if value.get("look") in names:
                    m[value["kind"]] = value["look"]
                else:                                     # no look: back to the show's map
                    m.pop(value["kind"], None)
                    if not m:
                        cfg["song_map"].pop(str(value["song"]))
            elif key == "look_save":                      # make or edit a look (rename with "was")
                look = clean_look(value)
                if not look:
                    return
                was = value.get("was") or look["name"]
                i = names.index(was) if was in names else None
                if look["name"] != was and look["name"] in names:
                    return self.show.say(f"A look called “{look['name']}” already exists", "warn")
                if i is None:
                    cfg["looks"].append(look)
                else:
                    cfg["looks"][i] = look
                    if was != look["name"]:
                        self._rename(was, look["name"])
                if self.look in (was, look["name"]):
                    self.look, self.target = look["name"], self._look_array(look["name"])
            elif key == "look_delete":
                if value not in names or len(names) == 1:
                    return
                cfg["looks"] = [l for l in cfg["looks"] if l["name"] != value]
                fallback = cfg["looks"][0]["name"]
                self._rename(value, fallback)
                if self.look == value:
                    self.look, self.target = fallback, self._look_array(fallback)
            elif key == "look_move":                      # reorder: {"name", "to": index}
                if value.get("name") not in names:
                    return
                look = cfg["looks"].pop(names.index(value["name"]))
                cfg["looks"].insert(int(_clamp(value.get("to"), 0, len(cfg["looks"]), 0)), look)
            elif key == "rig":                            # the first group (older apps)
                cfg["groups"][0] = clean_group({**cfg["groups"][0], **value})
                self._resize()
            elif key == "groups":
                groups = [clean_group(g, i) for i, g in enumerate(value or [])][:16]
                if not groups:
                    return
                cfg["groups"] = groups
                self._resize()
            elif key == "output":
                proto = value.get("protocol", "off")
                cfg["output"] = {"protocol": proto if proto in ("off", "artnet", "sacn") else "off",
                                 "host": str(value.get("host", "127.0.0.1")).strip() or "127.0.0.1",
                                 "universe": int(_clamp(value.get("universe", 0), 0, 32767, 0))}
                self.error = ""
            else:
                return
            if key in ("master", "reactive", "fade"):    # sliders send every frame of a drag: save once it stops
                self._dirty = time.monotonic()
            else:
                self._save()
        self.show.changed()

    def _rename(self, old, new):
        cfg = self.cfg
        for m in [cfg["map"], *cfg["song_map"].values()]:
            for k, v in m.items():
                if v == old:
                    m[k] = new

    def state(self):
        with self.lock:
            look = self._find(self.look) or {}
            return {**self.cfg, "rig": self.cfg["groups"][0], "look": self.look, "error": self.error,
                    "blackout": self.blackout, "fx": look.get("fx", "static"), "bpm": self._bpm(),
                    "fixtures": self.n, "kinds": list(DEFAULT["map"]), "fx_list": list(FX),
                    "types": list(CHANNELS), "rgb": self._rgb8()}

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

    def _bpm(self):
        try:
            bpm = self.tempo() if self.cfg["beat_sync"] else None
        except Exception:
            bpm = None
        return float(bpm) if bpm and 40 <= bpm <= 220 else None

    # ---- engine ---------------------------------------------------------
    def _effect(self, look, dt):
        """(n,) brightness and an (n,3) colour override (or None) for the look's effect."""
        fx, n = look.get("fx", "static"), self.n
        bpm = self._bpm()
        rate = look.get("speed", 1.0) * (bpm / 60 if bpm else 2.0)   # cycles a second; 120 bpm when unsure
        self.phase = (self.phase + dt * rate) % 1.0
        x = np.arange(n) / max(1, n)
        ones = np.ones(n)
        if fx == "chase":
            return np.maximum(0.08, 1 - ((self.phase - x) % 1.0) * 4), None
        if fx == "wave":
            return 0.55 + 0.45 * np.sin(2 * math.pi * (self.phase - x)), None
        if fx == "pulse":
            return ones * (0.3 + 0.7 * math.exp(-self.phase * 5)), None
        if fx == "rainbow":
            return ones, np.array([colorsys.hsv_to_rgb((self.phase + xi) % 1.0, 1, 1) for xi in x])
        if fx == "sparkle":
            self.spark *= math.exp(-dt / 0.15)
            pops = np.random.random(n) < dt * rate * 0.6
            self.spark[pops] = 1.0
            return 0.25 + 0.75 * self.spark, None
        if fx == "strobe":                                # capped at 3 flashes a second whatever the tempo
            period = max(FLASH_GAP, 1 / max(rate, 1e-3))
            return ones * (1.0 if (time.monotonic() % period) < 0.06 else 0.0), None
        return ones, None

    def tick(self, dt):
        """Advance the fade and effects by dt seconds and return the colours to output (n, 3) in 0..1."""
        with self.lock:
            look = self._find(self.look) or {}
            step = dt / max(0.05, self.cfg["fade"])
            self.cur += np.clip(self.target - self.cur, -step, step)
            self.pulse *= float(np.exp(-dt / 0.18))
            depth = self.cfg["reactive"] if time.monotonic() - self.fed < 1.0 else 0.0   # no audio: steady
            move = (1.0 - depth) + depth * min(1.0, 0.6 * self.energy + 0.5 * self.pulse)
            bright, colour = self._effect(look, dt)
            base = self.cur if colour is None else colour * look.get("level", 1.0)
            out = base * bright[:, None] * self.cfg["master"] * move
            self.out = np.zeros_like(out) if self.blackout else np.clip(out, 0.0, 1.0)
            # moving heads: aim from the look, "circle" sweeps them
            aim = np.array(look.get("pos", [0.5, 0.5]))
            if look.get("fx") == "circle":
                a = 2 * math.pi * self.phase + np.arange(self.n) * 0.4
                aim = aim + 0.18 * np.stack([np.cos(a), np.sin(a)], axis=1)
            self.pos += (np.clip(aim, 0, 1) - self.pos) * min(1.0, dt * 4)
            return self.out

    def _rgb8(self):
        return (self.out * 255).round().astype(int).tolist()

    def universes(self):
        return sorted({g["universe"] for g in self.cfg["groups"]})

    def dmx(self, universe=None):
        """The 512 channels of one universe (offset from the output's universe); the first group's by default."""
        with self.lock:
            groups = self.cfg["groups"]
            universe = groups[0]["universe"] if universe is None else universe
            buf, rgb, i0 = bytearray(512), self._rgb8(), 0
            for g in groups:
                ch = CHANNELS[g["type"]]
                for k in range(g["count"]):
                    r, gr, b = rgb[i0 + k]
                    a = g["start"] - 1 + k * ch
                    if g["universe"] != universe or a + ch > 512:
                        continue
                    pan, tilt = (int(round(v * 255)) for v in self.pos[i0 + k])
                    buf[a:a + ch] = {"rgb": (r, gr, b), "drgb": (255, r, gr, b), "rgba": (r, gr, b, 0),
                                     "rgbw": (r - min(r, gr, b), gr - min(r, gr, b), b - min(r, gr, b), min(r, gr, b)),
                                     "dimmer": (max(r, gr, b),),
                                     "mover": (pan, tilt, 255 if max(r, gr, b) else 0, r, gr, b)}[g["type"]]
                i0 += g["count"]
            return bytes(buf)

    def send(self):
        out = self.cfg["output"]
        if out["protocol"] == "off":
            return
        try:
            for u in self.universes():
                self.seq = self.seq % 255 + 1
                uni = out["universe"] + u
                if out["protocol"] == "artnet":
                    pkt = artnet_packet(uni, self.dmx(u), self.seq)
                else:
                    pkt = sacn_packet(max(1, uni), self.dmx(u), self.seq, self.cid)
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
        self._stop = threading.Event()              # a fresh one, so the console can be started again
        threading.Thread(target=self._run, args=(self._stop,), daemon=True).start()

    def stop(self):
        self._stop.set()
        if self._dirty:
            self._save()

    def _run(self, stop):
        last, n = time.monotonic(), 0
        while not stop.wait(1.0 / FPS):
            now = time.monotonic()
            self.tick(now - last)
            last = now
            self.send()
            if self._dirty and now - self._dirty > 1.0:
                with self.lock:
                    self._dirty = 0.0
                    self._save()
            n += 1
            if n % 4 == 0:                                # 10 times a second to the app
                rgb = self._rgb8()
                if rgb != self._last_pub:
                    self._last_pub = rgb
                    self.publish({"type": "lights", "rgb": rgb})
