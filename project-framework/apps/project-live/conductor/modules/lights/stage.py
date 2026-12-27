"""The stage the rig hangs in, for the 3D view and planning: its size and finishes, and what stands on
it (trusses, LED walls, risers, the band, speakers). Metres; x across (0 = centre), y up from the
floor, z toward the audience (0 = middle of the deck). Fixtures carry their own position ("pos").

    clean_stage(d)   whatever the window sent -> a stage that is safe to store and draw
"""
import re
import uuid

TYPES = {        # type -> default size (w, h, d). "person" is only kept so older shows still load.
    "truss": (8.0, 0.3, 0.3), "ring": (4.0, 0.3, 4.0), "tower": (0.3, 5.0, 0.3), "led": (4.0, 2.25, 0.12),
    "screen": (3.2, 1.8, 0.05), "riser": (3.0, 0.4, 2.0), "steps": (1.5, 0.6, 1.0), "column": (0.6, 4.0, 0.6),
    "flat": (4.0, 3.0, 0.1), "drums": (1.6, 1.2, 1.4), "keys": (1.4, 1.0, 0.6), "person": (0.5, 1.75, 0.4),
    "speaker": (0.7, 1.4, 0.6), "amp": (0.75, 1.5, 0.4), "bassamp": (0.68, 1.65, 0.46),
    "guitar": (0.4, 1.05, 0.3), "acoustic": (0.42, 1.08, 0.34), "electric": (0.4, 1.06, 0.3),
    "lespaul": (0.4, 1.05, 0.3), "bass": (0.42, 1.22, 0.32), "synth": (1.35, 1.28, 0.62),
    "mic": (0.4, 1.6, 0.4), "wedge": (0.6, 0.35, 0.5), "dj": (2.0, 1.05, 0.8), "piano": (1.5, 1.0, 1.9),
}
COLOURED = ("truss", "ring", "tower", "riser", "steps", "column", "flat", "speaker", "amp", "bassamp",
            "wedge", "dj", "piano", "drums", "guitar", "acoustic", "electric", "lespaul", "bass", "synth")
FLOORS = ("black", "blackdeck", "wood", "gloss", "concrete", "rubber")
WALLS = ("black", "curtain", "brick", "plaster", "led")
SHAPES = ("end", "thrust", "round", "tstage")     # end stage, thrust into the audience, in the round, T with a catwalk
CONTENT = ("look", "slides", "colour", "media", "off")
# preset "" = never designed: the window starts it from a preset
DEFAULT = {"preset": "", "shape": "end", "width": 12.0, "depth": 8.0, "deck": 0.6, "floor": "gloss", "wall": "curtain", "haze": 0.6, "objects": []}


def _num(v, lo, hi, d):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return d
    return d if v != v else round(min(hi, max(lo, v)), 3)


def clean_object(o):
    t = o.get("type")
    if t not in TYPES:
        return None
    w, h, d = TYPES[t]
    out = {"id": str(o.get("id") or "s" + uuid.uuid4().hex[:7])[:16], "type": t, "name": str(o.get("name") or t.title())[:32],
           "x": _num(o.get("x"), -60, 60, 0.0), "y": _num(o.get("y"), 0, 30, 0.0), "z": _num(o.get("z"), -60, 60, 0.0),
           "w": _num(o.get("w"), 0.05, 60, w), "h": _num(o.get("h"), 0.05, 30, h), "d": _num(o.get("d"), 0.02, 60, d),
           "ry": _num(o.get("ry"), -360, 360, 0.0), "locked": bool(o.get("locked")), "hidden": bool(o.get("hidden"))}
    if t in COLOURED or t in ("led", "screen"):
        c = str(o.get("color") or "")
        out["color"] = c if re.fullmatch(r"#[0-9a-fA-F]{6}", c) else None
    if t in ("led", "screen"):
        out["content"] = o.get("content") if o.get("content") in CONTENT else "look"
        out["media"] = str(o.get("media"))[:40] if o.get("media") else None
    return out


def clean_stage(d):
    d = d if isinstance(d, dict) else {}
    objs = [x for x in (clean_object(o) for o in (d.get("objects") or [])[:200] if isinstance(o, dict)) if x]
    seen, unique = set(), []
    for o in objs:                                        # ids stay unique, so the window can address them
        if o["id"] in seen:
            o["id"] = "s" + uuid.uuid4().hex[:7]
        seen.add(o["id"]); unique.append(o)
    return {"preset": str(d.get("preset") or "")[:24],
            "width": _num(d.get("width"), 4, 60, DEFAULT["width"]), "depth": _num(d.get("depth"), 3, 40, DEFAULT["depth"]),
            "deck": _num(d.get("deck"), 0, 3, DEFAULT["deck"]),
            "shape": d.get("shape") if d.get("shape") in SHAPES else "end",
            "floor": d.get("floor") if d.get("floor") in FLOORS else DEFAULT["floor"],
            "wall": d.get("wall") if d.get("wall") in WALLS else DEFAULT["wall"],
            "haze": _num(d.get("haze"), 0, 1, DEFAULT["haze"]), "objects": unique}
