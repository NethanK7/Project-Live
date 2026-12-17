"""The lights react to the band, part by part: the kick pumps, the snare flashes, a guitar riff moves
the colours along, the bass and the voice make the brightness breathe.

The parts come from project_framework.kits.audio: live (LiveStems, from the band's audio as it
plays) or from a song's analysed stems while its timeline plays in the app. Each part has a rule:

    {"on": bool, "group": group id | None (every fixture), "action": ..., "amount": 0..1, "color": "#rrggbb" | ""}

    pump      the fixtures dip between hits and punch on each one (a kick)
    flash     a hit lights them to the amount, then falls away (a snare); optional colour
    sparkle   random fixtures pop on each hit (hats)
    breathe   brightness follows the part's level (bass, a voice)
    step      each hit moves the colours one fixture along (a riff, a strum)

One amount for everything, from chilled to wild, scales them all. Flashes obey the same
3-a-second cap as every other flash.
"""
import math
import random

from .fx import FLASH_GAP, hex_rgb

PARTS = ("kick", "snare", "hats", "bass", "guitar", "vocals")
ACTIONS = ("pump", "flash", "sparkle", "breathe", "step")
DEFAULT = {
    "kick": {"on": True, "group": None, "action": "pump", "amount": 0.6, "color": ""},
    "snare": {"on": True, "group": None, "action": "flash", "amount": 0.5, "color": "#ffffff"},
    "hats": {"on": False, "group": None, "action": "sparkle", "amount": 0.4, "color": ""},
    "bass": {"on": True, "group": None, "action": "breathe", "amount": 0.35, "color": ""},
    "guitar": {"on": True, "group": None, "action": "step", "amount": 0.6, "color": ""},
    "vocals": {"on": False, "group": None, "action": "breathe", "amount": 0.3, "color": ""},
}


def clean_rules(rules, group_ids):
    out = {}
    for part in PARTS:
        r = {**DEFAULT[part], **((rules or {}).get(part) or {})}
        out[part] = {"on": bool(r["on"]), "group": r["group"] if r["group"] in group_ids else None,
                     "action": r["action"] if r["action"] in ACTIONS else DEFAULT[part]["action"],
                     "amount": min(1.0, max(0.0, float(r["amount"]))),
                     "color": r["color"] if isinstance(r["color"], str) and len(r["color"]) == 7 else ""}
    return out


class React:
    def __init__(self):
        self.env = {p: 0.0 for p in PARTS}        # 1 on a hit, falling away
        self.level = {p: 0.0 for p in PARTS}      # how loud the part is, 0..1
        self.step = {p: 0 for p in PARTS}
        self.sparks = {}
        self.last_hit = {p: -9.0 for p in PARTS}
        self.last_flash = -9.0
        self.heard = -9.0                         # when we last had audio (no audio: no reaction)

    def hit(self, part, rule, now):
        if rule["action"] == "flash":             # flashes share the 3-a-second cap
            if now - self.last_flash < FLASH_GAP:
                return
            self.last_flash = now
        self.env[part], self.last_hit[part] = 1.0, now
        self.step[part] += 1
        if rule["action"] == "sparkle":
            self.sparks[part] = now

    def apply(self, rules, amount, values, groups, everyone, dt, now):
        """Change `values` ({fixture: attributes}) in place."""
        for p in PARTS:
            self.env[p] *= math.exp(-dt / (0.25 if rules[p]["action"] == "pump" else 0.15))
        if amount <= 0 or now - self.heard > 1.0:
            return
        for part, r in rules.items():
            if not r["on"] or r["amount"] <= 0:
                continue
            ids = [i for i in (groups.get(r["group"], everyone) if r["group"] else everyone) if i in values]
            if not ids:
                continue
            a, env = r["amount"] * amount, self.env[part]
            act = r["action"]
            if act == "pump":
                k = (1 - 0.7 * a) + 0.7 * a * env
                for i in ids:
                    values[i]["dim"] *= k
            elif act == "breathe":
                k = (1 - a) + a * min(1.0, self.level[part] * 1.2)
                for i in ids:
                    values[i]["dim"] *= k
            elif act == "flash" and env * a > 0.01:
                col = hex_rgb(r["color"]) if r["color"] else None
                for i in ids:
                    v = values[i]
                    v["dim"] = max(v["dim"], env * a)
                    if col and env > 0.3:
                        v["r"], v["g"], v["b"] = col
            elif act == "sparkle" and now - self.sparks.get(part, -9) < 0.2:
                rnd = random.Random(self.step[part])               # the same fixtures for the whole sparkle
                for i in ids:
                    if rnd.random() < 0.35:
                        values[i]["dim"] = max(values[i]["dim"], env * a)
            elif act == "step" and len(ids) > 1:
                n, k = len(ids), self.step[part] % len(ids)
                cols = [(values[i].get("r", 1), values[i].get("g", 1), values[i].get("b", 1)) for i in ids]
                for j, i in enumerate(ids):
                    values[i]["r"], values[i]["g"], values[i]["b"] = cols[(j + k) % n]
