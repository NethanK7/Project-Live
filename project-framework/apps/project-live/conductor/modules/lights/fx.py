"""Time and movement: the beat clock, effects, and the step sequencer.

Everything that moves is timed in beats, so the lights stay in time with the band whatever the
tempo: an effect with rate 1 makes one cycle per beat, a chase list steps every N beats, and the
sequencer plays its steps in sixteenths (or eighths, or quarters) of the beat.

Safety: nothing flashes faster than 3 times a second (photosensitive epilepsy guidance: Ofcom,
WCAG 2.3.1), whatever the tempo, the rate or the pattern.
"""
import colorsys
import math
import random
import time

FLASH_GAP = 1 / 3                  # seconds between flashes, at least
FALLBACK_BPM = 120.0

# type -> what it moves
FX = {
    "wave": "dim", "chase": "dim", "pulse": "dim", "sparkle": "dim", "strobe": "dim",
    "rainbow": "color", "colorchase": "color",
    "circle": "position", "sweep": "position",
}
FX_LABEL = {"wave": "Wave", "chase": "Chase", "pulse": "Pulse on the beat", "sparkle": "Sparkle", "strobe": "Strobe (max 3/s)",
            "rainbow": "Rainbow", "colorchase": "Colour chase", "circle": "Circle (movers)", "sweep": "Pan sweep (movers)"}


def hex_rgb(h):
    try:
        return [int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]
    except (TypeError, ValueError, IndexError):
        return [1.0, 1.0, 1.0]


def clean_fx(fx, fixture_ids):
    t = fx.get("type")
    if t not in FX:
        return None
    ids = [i for i in fx.get("fixtures", []) if i in fixture_ids]
    num = lambda k, lo, hi, d: min(hi, max(lo, float(fx.get(k, d) if fx.get(k) is not None else d)))
    return {"type": t, "fixtures": ids, "rate": num("rate", 0.0625, 8, 1), "spread": num("spread", 0, 4, 1),
            "size": num("size", 0, 1, 0.9),
            "colors": [c for c in fx.get("colors", []) if isinstance(c, str) and len(c) == 7][:8] or ["#ff2ca8", "#19c3ff"]}


class Clock:
    """The beat: tempo from the AI (what the band plays), from taps, or typed in."""
    def __init__(self, cfg, heard):
        self.cfg, self.heard = cfg, heard          # cfg: {"source": "ai"|"tap"|"manual", "bpm": float}
        self.beats, self.taps = 0.0, []

    def bpm(self):
        if self.cfg["source"] == "ai":
            try:
                b = self.heard()
            except Exception:
                b = None
            if b and 40 <= b <= 240:
                return float(b)
        return float(self.cfg.get("bpm") or FALLBACK_BPM)

    def tick(self, dt):
        self.beats += dt * self.bpm() / 60

    def tap(self, now=None):
        now = time.monotonic() if now is None else now
        if self.taps and now - self.taps[-1] > 2.0:
            self.taps = []
        self.taps = (self.taps + [now])[-8:]
        if len(self.taps) >= 2:
            gaps = [b - a for a, b in zip(self.taps, self.taps[1:], strict=False)]
            self.cfg["bpm"] = round(min(240.0, max(40.0, 60 / (sum(gaps) / len(gaps)))), 1)
            self.cfg["source"] = "tap"
        self.beats = float(math.floor(self.beats + 0.5))       # the tap is on the beat


class FxRunner:
    """Applies effects to attribute values. Keeps per-effect memory (sparkle, strobe timing)."""
    def __init__(self):
        self.mem = {}

    def apply(self, fx, values, beats, dt, now, key):
        ids = [i for i in fx["fixtures"] if i in values]
        if not ids:
            return
        phase = beats * fx["rate"]
        size, spread, n = fx["size"], fx["spread"], len(ids)
        t = fx["type"]
        for k, fid in enumerate(ids):
            v, x = values[fid], k / n
            p = phase - spread * x
            if t == "wave":
                v["dim"] *= (1 - size) + size * (0.5 + 0.5 * math.sin(2 * math.pi * p))
            elif t == "chase":
                v["dim"] *= (1 - size) + size * max(0.0, 1 - (p % 1.0) * 4)
            elif t == "pulse":
                v["dim"] *= (1 - size) + size * math.exp(-(phase % 1.0) * 5)
            elif t == "sparkle":
                m = self.mem.setdefault((key, fid), [0.0])
                m[0] *= math.exp(-dt / 0.15)
                if random.random() < dt * fx["rate"] * 2:
                    m[0] = 1.0
                v["dim"] *= (1 - size) + size * m[0]
            elif t == "strobe":
                m = self.mem.setdefault((key, "strobe"), [0.0])
                if now - m[0] >= max(FLASH_GAP, 1 / max(fx["rate"] * 2, 1e-3)):
                    m[0] = now
                v["dim"] *= 1.0 if now - m[0] < 0.06 else 1 - size
            elif t == "rainbow":
                v["r"], v["g"], v["b"] = colorsys.hsv_to_rgb(p % 1.0, 1, 1)
            elif t == "colorchase":
                cols = fx["colors"]
                v["r"], v["g"], v["b"] = hex_rgb(cols[int(p * len(cols)) % len(cols)])
            elif t == "circle":
                a = 2 * math.pi * p
                v["pan"] = min(1.0, max(0.0, v.get("pan", 0.5) + 0.2 * size * math.cos(a)))
                v["tilt"] = min(1.0, max(0.0, v.get("tilt", 0.5) + 0.2 * size * math.sin(a)))
            elif t == "sweep":
                v["pan"] = min(1.0, max(0.0, v.get("pan", 0.5) + 0.3 * size * math.sin(2 * math.pi * p)))


class Sequencer:
    """A step sequencer for light: tracks of steps, like a drum machine.

    track: {"name", "fixtures": [ids], "action": "flash" | "hold", "color": "#rrggbb" | "", "level": 0..1,
            "steps": [0/1, ...]}
    flash: the step hits the fixtures at full and they fall away (a kick, a snare).
    hold:  the fixtures show the track's colour and level while the step is on.
    """
    def __init__(self):
        self.step, self.last_step, self.env, self.last_hit = -1, -1, {}, {}

    def apply(self, cfg, values, beats, now):
        if not cfg["on"] or not cfg["tracks"]:
            self.step = -1
            return
        steps = cfg["steps"]
        self.step = int(beats * cfg["per_beat"]) % steps
        new = self.step != self.last_step
        self.last_step = self.step
        for i, tr in enumerate(cfg["tracks"]):
            on = bool(tr["steps"][self.step]) if self.step < len(tr["steps"]) else False
            col = hex_rgb(tr["color"]) if tr.get("color") else None
            if tr["action"] == "flash":
                if new and on and now - self.last_hit.get(i, -9) >= FLASH_GAP:
                    self.last_hit[i] = now
                env = math.exp(-(now - self.last_hit.get(i, -9)) / 0.12) * tr["level"]
                if env < 0.01:
                    continue
                for fid in tr["fixtures"]:
                    v = values.get(fid)
                    if v is not None:
                        v["dim"] = max(v["dim"], env)
                        if col:
                            v["r"], v["g"], v["b"] = col
            elif on:
                for fid in tr["fixtures"]:
                    v = values.get(fid)
                    if v is not None:
                        v["dim"] = tr["level"]
                        if col:
                            v["r"], v["g"], v["b"] = col
