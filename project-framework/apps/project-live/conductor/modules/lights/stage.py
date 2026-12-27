"""The stage the rig hangs in, for the 3D view and planning: its size and finishes, and what stands on
it (trusses, LED walls, risers, the band, speakers). Metres; x across (0 = centre), y up from the
floor, z toward the audience (0 = middle of the deck). Fixtures carry their own position ("pos").

    clean_stage(d)   whatever the window sent -> a stage that is safe to store and draw
"""
import uuid

TYPES = {        # type -> default size (w, h, d)
    "truss": (8.0, 0.3, 0.3), "led": (4.0, 2.25, 0.12), "riser": (3.0, 0.4, 2.0), "drums": (1.6, 1.2, 1.4),
    "person": (0.5, 1.75, 0.4), "speaker": (0.7, 1.4, 0.6), "screen": (3.2, 1.8, 0.05),
}
FLOORS = ("black", "wood", "gloss", "concrete")
WALLS = ("black", "curtain", "brick", "led")
CONTENT = ("look", "slides", "off")
DEFAULT = {"preset": "club", "width": 12.0, "depth": 8.0, "deck": 0.6, "floor": "gloss", "wall": "curtain", "haze": 0.6, "objects": []}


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
           "ry": _num(o.get("ry"), -360, 360, 0.0)}
    if t in ("led", "screen"):
        out["content"] = o.get("content") if o.get("content") in CONTENT else "look"
    return out


def clean_stage(d):
    d = d if isinstance(d, dict) else {}
    objs = [x for x in (clean_object(o) for o in (d.get("objects") or [])[:200] if isinstance(o, dict)) if x]
    seen, unique = set(), []
    for o in objs:                                        # ids stay unique, so the window can address them
        if o["id"] in seen:
            o["id"] = "s" + uuid.uuid4().hex[:7]
        seen.add(o["id"]); unique.append(o)
    return {"preset": str(d.get("preset") or DEFAULT["preset"])[:24],
            "width": _num(d.get("width"), 4, 60, DEFAULT["width"]), "depth": _num(d.get("depth"), 3, 40, DEFAULT["depth"]),
            "deck": _num(d.get("deck"), 0, 3, DEFAULT["deck"]),
            "floor": d.get("floor") if d.get("floor") in FLOORS else DEFAULT["floor"],
            "wall": d.get("wall") if d.get("wall") in WALLS else DEFAULT["wall"],
            "haze": _num(d.get("haze"), 0, 1, DEFAULT["haze"]), "objects": unique}
