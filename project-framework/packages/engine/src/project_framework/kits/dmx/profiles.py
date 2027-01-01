"""The fixture library: what each DMX channel of a fixture does.

A profile is a list of channels; each channel controls one attribute. Pan and tilt can be 16-bit
("pan" then "pan.fine"). A default is the raw DMX value (0..255) the channel rests at, e.g. a shutter
that must sit "open" for any light to come out.

    "dim"   intensity             "r" "g" "b" "w" "a" "uv"   colour mixing
    "pan" "tilt"  position        "shutter" "zoom" "focus" "iris" "color" "gobo" "prism" "speed" "fog"
    "ch"    any other channel (held at its default)

Built-in profiles cover generic LED and conventional fixtures and generic moving heads. Real
fixtures ship with a manual that lists their channels in the mode you set on them: make a custom
profile with the same channels in the same order.
"""
ATTRS = {
    "dim": "Intensity", "r": "Red", "g": "Green", "b": "Blue", "w": "White", "a": "Amber", "uv": "UV",
    "pan": "Pan", "tilt": "Tilt", "shutter": "Shutter", "zoom": "Zoom", "focus": "Focus", "iris": "Iris",
    "color": "Colour wheel", "gobo": "Gobo", "prism": "Prism", "speed": "Move speed", "fog": "Fog", "ch": "Other",
}
COLOR = ("r", "g", "b", "w", "a", "uv")
POSITION = ("pan", "tilt")


def _ch(spec):
    """'pan.fine' / 'shutter=255' / 'r' -> {'attr', 'fine', 'default'}"""
    name, _, default = spec.partition("=")
    attr, _, fine = name.partition(".")
    return {"attr": attr, "fine": fine == "fine", "default": int(default or 0)}


# How a fixture looks and throws light in the 3D view (its "kind" says how it is programmed).
MODELS = ("par", "wash", "spot", "hybrid", "beam", "bar", "blinder", "strobe", "fresnel", "profile", "cyc", "tube", "matrix", "sunstrip",
          "follow", "laser", "fx", "co2", "spark")


def _model(kind):
    return {"mover": "wash", "dimmer": "fresnel"}.get(kind, kind if kind in MODELS else "par")


def _p(pid, name, kind, *specs, model=None):
    return {"id": pid, "name": name, "kind": kind, "model": model or _model(kind), "builtin": True, "channels": [_ch(s) for s in specs]}


BUILTIN = [
    _p("dimmer", "Dimmer (1 ch)", "dimmer", "dim"),
    _p("rgb", "LED par RGB (3 ch)", "par", "r", "g", "b"),
    _p("drgb", "LED par Dimmer + RGB (4 ch)", "par", "dim", "r", "g", "b"),
    _p("rgbw", "LED par RGBW (4 ch)", "par", "r", "g", "b", "w"),
    _p("drgbw", "LED par Dimmer + RGBW (5 ch)", "par", "dim", "r", "g", "b", "w"),
    _p("rgba", "LED par RGBA (4 ch)", "par", "r", "g", "b", "a"),
    _p("drgbws", "LED par Dimmer + RGBW + Strobe (6 ch)", "par", "dim", "r", "g", "b", "w", "shutter"),
    _p("rgbwauv", "LED par RGBWA+UV (6 ch)", "par", "r", "g", "b", "w", "a", "uv"),
    _p("mover", "Moving head wash (6 ch)", "mover", "pan", "tilt", "dim", "r", "g", "b"),
    _p("wash16", "Moving head wash 16-bit (11 ch)", "mover", "pan", "pan.fine", "tilt", "tilt.fine", "speed",
       "dim", "shutter=255", "r", "g", "b", "w"),
    _p("spot16", "Moving head spot 16-bit (11 ch)", "mover", "pan", "pan.fine", "tilt", "tilt.fine", "speed",
       "dim", "shutter=255", "color", "gobo", "prism", "focus=128", model="spot"),
    _p("beam", "Moving head beam (10 ch)", "mover", "pan", "pan.fine", "tilt", "tilt.fine", "speed", "dim", "shutter=255", "color", "gobo", "prism", model="beam"),
    _p("zoomwash", "LED zoom wash RGBW (8 ch)", "mover", "pan", "tilt", "dim", "r", "g", "b", "w", "zoom"),
    _p("bar8", "LED bar RGB 8 px (24 ch)", "par", *(["r", "g", "b"] * 8), model="bar"),
    _p("blinder2", "Blinder 2-lite (2 ch)", "strobe", "dim", "dim", model="blinder"),
    _p("fresnel", "Fresnel / PAR can (1 ch)", "dimmer", "dim"),
    _p("laser", "Laser RGB (6 ch)", "par", "dim", "r", "g", "b", "ch", "speed", model="laser"),
    _p("hybrid", "Moving head hybrid (16 ch)", "mover", "pan", "pan.fine", "tilt", "tilt.fine", "speed", "dim", "shutter=255", "r", "g", "b", "w",
       "zoom", "gobo", "prism", "focus=128", "iris", model="hybrid"),
    _p("ers", "Profile / ERS spot (1 ch)", "dimmer", "dim", model="profile"),
    _p("cyc", "Cyc light RGBW (4 ch)", "par", "r", "g", "b", "w", model="cyc"),
    _p("tube", "Pixel tube RGB (3 ch)", "par", "r", "g", "b", model="tube"),
    _p("matrix", "Matrix blinder 5×5 (1 ch)", "strobe", "dim", model="matrix"),
    _p("sunstrip", "Sunstrip 10-lamp (10 ch)", "dimmer", *(["dim"] * 10), model="sunstrip"),
    _p("follow", "Followspot (4 ch)", "dimmer", "dim", "r", "g", "b", model="follow"),
    _p("hazer", "Hazer (2 ch: output, fan)", "fx", "fog", "ch"),
    _p("co2", "CO2 jet (1 ch)", "strobe", "dim", model="co2"),
    _p("spark", "Cold spark machine (2 ch)", "strobe", "dim", "ch", model="spark"),
    _p("strobe", "Strobe (2 ch: intensity, rate)", "strobe", "dim", "ch"),
    _p("uvbar", "UV bar (1 ch)", "par", "uv", model="bar"),
    _p("fog", "Fog / haze machine (1 ch)", "fx", "fog"),
]


def clean_profile(p, existing_ids=()):
    """A custom profile from the app, made safe to store (None if unusable)."""
    name = str(p.get("name", "")).strip()[:40]
    chans = []
    for c in (p.get("channels") or [])[:48]:
        attr = c.get("attr") if c.get("attr") in ATTRS else "ch"
        chans.append({"attr": attr, "fine": bool(c.get("fine")) and attr in POSITION,
                      "default": max(0, min(255, int(c.get("default") or 0)))})
    if not name or not chans:
        return None
    pid = str(p.get("id") or "").strip()[:40]
    if not pid or pid in {b["id"] for b in BUILTIN}:
        base = "custom-" + "".join(ch if ch.isalnum() else "-" for ch in name.lower()).strip("-")
        pid, n = base, 2
        while pid in existing_ids:
            pid, n = f"{base}-{n}", n + 1
    kind = "mover" if any(c["attr"] in POSITION for c in chans) else "par"
    model = p.get("model") if p.get("model") in MODELS else _model(kind)
    out = {"id": pid, "name": name, "kind": kind, "model": model, "builtin": False, "channels": chans}
    if kind == "mover":                           # the head's real travel, from its manual (most: 540° and 270°)
        for k, lo, hi, d in (("pan_deg", 90, 720, 540), ("tilt_deg", 90, 360, 270)):
            try:
                out[k] = max(lo, min(hi, float(p.get(k) or d)))
            except (TypeError, ValueError):
                out[k] = d
    return out


def footprint(profile):
    return len(profile["channels"])


def attrs(profile):
    return {c["attr"] for c in profile["channels"]}
