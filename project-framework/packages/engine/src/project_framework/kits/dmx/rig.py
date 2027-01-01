"""The patch: which fixtures exist, where they listen (universe + start address), where they hang.

A fixture's attributes are kept as numbers 0..1 ("dim", "r", "pan" ...). encode() turns them into
the DMX bytes its profile expects: 16-bit channels for fine pan/tilt, white taken out of the colour
for RGBW fixtures, and a virtual dimmer for fixtures that have colour but no dimmer channel.
"""
from .profiles import POSITION, footprint

UNIVERSES = 64                       # universes 1..64 (each 512 channels)
STANDARD = {"pan": 540.0, "tilt": 270.0}   # the travel every pan/tilt value in the app means (and most heads have)


def _num(v, lo, hi, default, cast=float):
    try:
        return cast(min(hi, max(lo, cast(v))))
    except (TypeError, ValueError):
        return default


def clean_fixture(f, profiles, fid):
    p = profiles.get(f.get("profile")) or profiles["rgb"]
    size = footprint(p)
    return {
        "id": fid,
        "name": str(f.get("name") or f"{p['name'].split(' (')[0]} {fid}").strip()[:32],
        "profile": p["id"],
        "universe": _num(f.get("universe"), 1, UNIVERSES, 1, int),
        "address": _num(f.get("address"), 1, 513 - size, 1, int),
        "x": _num(f.get("x"), 0, 1, 0.5), "y": _num(f.get("y"), 0, 1, 0.5),
        "invert_pan": bool(f.get("invert_pan")), "invert_tilt": bool(f.get("invert_tilt")),
        # where it hangs in 3D (metres) and how it is turned (tilt, yaw in degrees); None = not placed yet
        "pos": _vec(f.get("pos"), (-60, 0, -60), (60, 30, 60)),
        "rot": _vec(f.get("rot"), (-180, -360), (180, 360)),
        "rdm": str(f["rdm"])[:16] if f.get("rdm") else None,      # the RDM UID it was found with
    }


def _vec(v, lo, hi):
    if not isinstance(v, (list, tuple)) or len(v) != len(lo):
        return None
    try:
        return [round(min(b, max(a, float(x))), 3) for x, a, b in zip(v, lo, hi, strict=True)]
    except (TypeError, ValueError):
        return None


def next_address(fixtures, profiles, universe, size):
    """The first address in `universe` with `size` free channels in a row (None if it is full)."""
    used = bytearray(513)
    for f in fixtures:
        if f["universe"] == universe:
            n = footprint(profiles[f["profile"]])
            used[f["address"]:f["address"] + n] = b"\1" * n
    run = 0
    for a in range(1, 513):
        run = 0 if used[a] else run + 1
        if run == size:
            return a - size + 1
    return None


def clashes(fixtures, profiles):
    """Ids of fixtures whose channels overlap another fixture's."""
    owner, bad = {}, set()
    for f in fixtures:
        for a in range(f["address"], f["address"] + footprint(profiles[f["profile"]])):
            key = (f["universe"], a)
            if key in owner:
                bad.update((owner[key], f["id"]))
            owner[key] = f["id"]
    return sorted(bad)


def defaults(profile):
    """Where a fixture rests: dark, white, centred, every other channel at its own default."""
    v = {"dim": 0.0, "r": 1.0, "g": 1.0, "b": 1.0, "w": 0.0, "a": 0.0, "uv": 0.0, "pan": 0.5, "tilt": 0.5}
    for c in profile["channels"]:
        if c["attr"] not in v and not c["fine"]:
            v.setdefault(c["attr"], c["default"] / 255)
    return v


# A colour wheel's slots, spread evenly over its DMX range (a generic wheel: real ones differ per model).
WHEEL = [(1, 1, 1), (1, 0, 0), (1, 0.45, 0), (1, 0.85, 0), (0, 1, 0), (0, 0.8, 1), (0, 0.2, 1), (0.9, 0, 1)]


def shown(profile, v):
    """The light a fixture puts out, for pictures of the rig: (r, g, b) 0..255, everything it has counted:
    RGB, white, amber and UV LEDs, or a colour wheel; a fixture with no colour at all shows white."""
    has = {c["attr"] for c in profile["channels"]}
    rgb = has & {"r", "g", "b"}
    if rgb:
        r, g, b = (v.get(k, 1.0) for k in ("r", "g", "b"))
    elif "color" in has:
        r, g, b = WHEEL[min(len(WHEEL) - 1, int(v.get("color", 0.0) * len(WHEEL)))]
    elif has & {"w", "a", "uv"}:
        r = g = b = 0.0
    else:
        r = g = b = 1.0
    w, a, uv = (v.get(k, 0.0) if k in has else 0.0 for k in ("w", "a", "uv"))
    r, g, b = r + w + a + 0.35 * uv, g + w + 0.55 * a, b + w + uv
    top = max(1.0, r, g, b)                           # mixed past white: keep the hue, cap the level
    d = v.get("dim", 0.0)
    return [int(round(min(1.0, x / top) * d * 255)) for x in (r, g, b)]


def encode(fixture, profile, v):
    """Attribute values (0..1) -> the fixture's DMX bytes."""
    chans = profile["channels"]
    has = {c["attr"] for c in chans}
    dim = v.get("dim", 0.0)
    r, g, b = v.get("r", 1.0), v.get("g", 1.0), v.get("b", 1.0)
    w, a, uv = v.get("w", 0.0), v.get("a", 0.0), v.get("uv", 0.0)
    if "w" in has:                                # an RGBW fixture shows white best with its white LED
        m = min(r, g, b)
        r, g, b, w = r - m, g - m, b - m, min(1.0, w + m)
    if "dim" not in has:                          # no dimmer channel: dim the colour itself
        r, g, b, w, a, uv = (x * dim for x in (r, g, b, w, a, uv))
    vals = {"dim": dim, "r": r, "g": g, "b": b, "w": w, "a": a, "uv": uv}
    for k in POSITION:
        x = v.get(k, 0.5)
        # the app works in one frame (pan over 540°, tilt over 270°); this head's real travel may differ
        x = 0.5 + (x - 0.5) * STANDARD[k] / profile.get(f"{k}_deg", STANDARD[k])
        vals[k] = 1 - x if fixture.get(f"invert_{k}") else x
    out = bytearray()
    for c in chans:
        attr = c["attr"]
        x = vals.get(attr, v.get(attr))
        if x is None:
            out.append(c["default"])
            continue
        x16 = int(round(max(0.0, min(1.0, x)) * 65535))
        out.append(x16 & 0xFF if c["fine"] else x16 >> 8)
    return bytes(out)


# RDM product categories (E1.20 Table A-5) -> the kind of fixture it is
CATEGORY_KIND = {0x0101: "par", 0x0102: "mover", 0x0103: "mover", 0x0500: "dimmer", 0x0501: "dimmer", 0x0401: "fx", 0x0402: "fx"}


def match_found(found, fixtures, profiles):
    """Lights that answered RDM, set against the patch: for each, the fixture patched at its address (if any),
    whether it lines up ("ok", "moved": patched elsewhere, "size": a different channel count, "new": not
    patched), and a built-in profile with its channel count to patch it as."""
    out = []
    for d in found:
        at = next((f for f in fixtures if f["universe"] == d["universe"] and f["address"] == d["address"]), None)
        size = d.get("footprint")
        if at:
            state = "ok" if not size or footprint(profiles[at["profile"]]) == size else "size"
        else:
            state = "moved" if any(f.get("rdm") == d["uid"] for f in fixtures) else "new"
        kind = CATEGORY_KIND.get(d.get("category") or 0, CATEGORY_KIND.get((d.get("category") or 0) & 0xFF00))
        fits = [p for p in profiles.values() if size and footprint(p) == size]
        best = next((p for p in fits if p["kind"] == kind), fits[0] if fits else None)
        out.append({**d, "kind": kind, "fixture": at["id"] if at else None, "state": state, "profile": best["id"] if best else None})
    return out
