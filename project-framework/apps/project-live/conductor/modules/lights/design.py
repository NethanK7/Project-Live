"""The rig as a lighting designer sees it: what each light is for, and where the moving heads can point.

    roles(fixtures, profiles, stage)  -> {fixture id: role}, from each light's type and where it hangs
    aims(fixtures, profiles, stage)   -> {fixture id: {target: (pan, tilt)}} for every moving head
    aim(pos, rot, target)             -> (pan, tilt) 0..1 that point a head at a point on the stage

Roles, as a designer would split a rig:
    front   profiles, followspots and anything out front: the band's faces, warm and steady
    wash    pars, battens and washes over the stage: they carry the colour and punch on the beat
    floor   uplights and cyc floods on the deck: a second colour from below and on the back wall
    movers  moving heads: on the players, then out over the crowd and into the air on the big moments
    strobe  strobes and blinders: flashes on the drop and at the top of a build
Effects (CO2, sparks, lasers, haze) get no role: they are fired by hand.

Aiming uses exactly the 3D view's head (web/src/lights/stage3d/positions.ts aim): pan over 540°,
tilt over 270°, 0.5 = straight down, turned by the fixture's own "rot".
"""
import math

ROLES = {   # role -> (lane name, what Generate has it do)
    "front": ("Front light", "warm white on the band's faces, steady so they are always seen"),
    "wash": ("Stage wash", "the palette from above, a colour change on the beat, punching on the kick"),
    "floor": ("Floor & cyc", "a second colour from below and on the back wall, moving slowly"),
    "movers": ("Moving heads", "on the players in the verses, fanned over the crowd and up into the haze on the drops"),
    "strobe": ("Strobes & blinders", "flashes on the drop's snare and the last bars of each build"),
}
EFFECTS = ("co2", "spark", "laser", "fx")
FLOOR_MODELS = ("co2", "spark", "cyc")
FRONT_MODELS = ("profile", "follow")
PLAYERS = {"drums": 1.0, "mic": 1.45, "guitar": 1.3, "acoustic": 1.3, "electric": 1.3, "lespaul": 1.3, "bass": 1.3,
           "keys": 1.2, "synth": 1.2, "piano": 1.2, "dj": 1.35}      # what stands on the deck -> head height of whoever plays it
TARGETS = ("lead", "band", "drums", "centre", "crowd", "air", "cross")
D = math.pi / 180


def where(f, model, st):
    """A fixture's place in metres: its own "pos", else where the 3D view hangs it (rig3d.ts defaultPos)."""
    if f.get("pos"):
        return [float(v) for v in f["pos"][:3]]
    w, d, deck = st["width"], st["depth"], st["deck"]
    x, y = f.get("x", 0.5), f.get("y", 0.5)
    if model in FLOOR_MODELS:
        return [(x - 0.5) * w * 0.8, deck, -d / 2 + 0.4 if model == "cyc" else d / 2 - 0.6]
    top = max([deck + 4.5] + [o["y"] for o in st["objects"] if o["type"] == "truss"])
    return [(x - 0.5) * w * 0.9, top - 0.35, -d / 2 + 0.8 + y * (d - 1.6)]


def role_of(f, p, st):
    model, kind = p.get("model"), p["kind"]
    if model in EFFECTS or kind == "fx":
        return None
    if kind == "strobe":
        return "strobe"
    if kind == "mover":
        return "movers"
    x, y, z = where(f, model, st)
    if model in FRONT_MODELS or (z > st["depth"] / 2 - 0.3 and y > st["deck"] + 1.5):
        return "front"
    if model in ("cyc", "sunstrip") or y < st["deck"] + 0.8:
        return "floor"
    return "wash"


def roles(fixtures, profiles, st):
    return {f["id"]: r for f in fixtures if (r := role_of(f, profiles[f["profile"]], st))}


def aim(pos, rot, target):
    """Pan and tilt (0..1) that point a head hung at `pos`, turned by `rot` [tilt°, turn°], at `target`."""
    x, y, z = (t - p for t, p in zip(target, pos, strict=True))
    n = math.sqrt(x * x + y * y + z * z) or 1.0
    x, y, z = x / n, y / n, z / n
    if rot:                                            # into the fixture's own frame: undo its turn, then its tilt
        yw, tl = -rot[1] * D, -rot[0] * D
        x, z = x * math.cos(yw) + z * math.sin(yw), -x * math.sin(yw) + z * math.cos(yw)
        y, z = y * math.cos(tl) - z * math.sin(tl), y * math.sin(tl) + z * math.cos(tl)
    s = math.hypot(x, z)
    a, yaw = math.atan2(s, -y), (math.atan2(-x, -z) if s > 1e-6 else 0.0)
    clamp = lambda v: round(min(1.0, max(0.0, v)), 4)
    return clamp(0.5 + yaw / (540 * D)), clamp(0.5 - a / (270 * D))


def players(st):
    """Where the band is: a head-height point for each instrument or mic on the deck, left to right."""
    out = [(o["type"], [o["x"], o["y"] + PLAYERS[o["type"]], o["z"]]) for o in st["objects"] if o["type"] in PLAYERS and not o.get("hidden")]
    return sorted(out, key=lambda t: t[1][0]) or [("mic", [0.0, st["deck"] + 1.45, 0.0])]


def aims(fixtures, profiles, st):
    """Every moving head's pan and tilt for each named target, worked out from where it hangs."""
    band = players(st)
    mics = [p for t, p in band if t == "mic"]
    lead = min(mics or [p for _, p in band], key=lambda p: abs(p[0]) - p[2] * 0.5)      # the mic nearest front and centre
    drums = next((p for t, p in band if t == "drums"), [0.0, st["deck"] + 1.0, -st["depth"] / 4])
    heads = sorted((f for f in fixtures if profiles[f["profile"]]["kind"] == "mover"),
                   key=lambda f: where(f, profiles[f["profile"]].get("model"), st)[0])
    out, front = {}, st["depth"] / 2
    for k, f in enumerate(heads):
        pos, rot = where(f, profiles[f["profile"]].get("model"), st), f.get("rot")
        share = k / max(1, len(heads) - 1)
        mine = band[min(len(band) - 1, round(share * (len(band) - 1)))][1]
        spots = {
            "lead": lead, "band": mine, "drums": drums,
            "centre": [0.0, st["deck"], front * 0.35],
            "crowd": [pos[0] * 1.4, 1.2, front + 6.0],                       # fanned out over the audience
            "air": [pos[0] * 1.8, st["deck"] + 14.0, front + 2.0],            # straight up into the haze, splayed
            "cross": [-pos[0] * 1.2, 1.2, front + 4.0],                       # crossing the stage
        }
        out[f["id"]] = {t: aim(pos, rot, spots[t]) for t in TARGETS}
    return out
