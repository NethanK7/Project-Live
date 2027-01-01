"""Song timelines: lighting written against a song's own time, generated from the music and a vibe.

    1. analyse   the song's audio -> beats, energy, sections (conductor/recognition/music/analysis.py)
    2. vibe      plain words -> palette, energy, movement, strobe, how it builds   (parse_vibe)
    3. generate  one lane per role in the rig (design.py), clips for every section (generate)
    4. edit      move, stretch, recolour, add or delete clips in the app
    5. play      from the transport; effects run on the song's real beats

A clip:  {"id", "start", "end", "kind": "look" | "hit", "colors": [hex], "level": 0..1,
          "from": 0..1 | None (ramp from this level to `level` across the clip), "fx": type | None,
          "rate": cycles per beat, "size": 0..1}
A hit is a short flash accent (a strobe on the drop); hits are capped at 3 a second like every flash.

Under the clips, Generate writes a score for each lane, so the lighting moves on every beat:
    lane["score"] = [[t, colour index, accent, level, spread], ...]   one per beat, plus every kick off the beat
    lane["moves"] = [[t, target], ...]                                moving heads: a named place on bars (and guitar
                                                                      hits); each head's own pan/tilt for it is design.aims
The clip playing at that moment gives the palette and the base level; the score says which colour of
it, how hard the beat punches (harder when a real kick lands) and how bright (bass and energy, rising
through builds). "spread" alternates the palette across the fixtures (drops).
"""
import bisect
import colorsys
import math
import re
import time
import uuid

from .design import PLAYERS, ROLES, roles
from .fx import FLASH_GAP, FX, hex_rgb

KINDS = ("intro", "verse", "build", "drop", "breakdown", "outro")
HIT_LEN = 0.4

# ---- the brief: plain words -> what the lighting should do ---------------------------------------------
COLOURS = {
    "red": "#ff1e1e", "crimson": "#c8102e", "scarlet": "#ff2400", "orange": "#ff6a00", "amber": "#ffb000", "gold": "#ffc44d",
    "yellow": "#ffe14d", "green": "#1ee86a", "emerald": "#00b35c", "lime": "#9dff00", "teal": "#00c2b2", "turquoise": "#19d3c5",
    "cyan": "#19c3ff", "aqua": "#19e3ff", "ice": "#cfe8ff", "blue": "#1e56ff", "navy": "#14226e", "indigo": "#3a1aff",
    "purple": "#7a2cff", "violet": "#9b3dff", "lavender": "#b48cff", "magenta": "#ff2ca8", "pink": "#ff5fb8", "rose": "#ff4f7b",
    "coral": "#ff6f4f", "peach": "#ffb38a", "white": "#fff3e6", "silver": "#dfe6ff", "uv": "#5a00ff",
}
SHADES = ("deep", "dark", "light", "pale", "soft", "pastel")
MOODS = {     # word -> (palette, energy, movement, strobe); genres are moods too
    "warm": (["#ff8a1e", "#ffc44d", "#ff5a1e"], None, None, None), "cool": (["#1e56ff", "#19c3ff", "#7a2cff"], None, None, None),
    "moody": (["#16245c", "#5a1a8c", "#b3471d"], 0.75, 0.35, None), "dark": (["#16245c", "#3a1a5e"], 0.6, None, None),
    "worship": (["#7a2cff", "#ff2ca8", "#1e56ff"], 0.8, 0.4, 0.0), "intimate": (["#ffb36b", "#ff8a1e"], 0.55, 0.15, 0.0),
    "calm": (None, 0.55, 0.2, 0.0), "gentle": (None, 0.55, 0.2, 0.0), "soft": (None, 0.6, 0.2, 0.0), "chill": (None, 0.6, 0.3, 0.0),
    "dreamy": (["#7a2cff", "#19c3ff", "#ff5fb8"], 0.65, 0.4, 0.0), "elegant": (["#fff3e6", "#ffc44d"], 0.7, 0.25, 0.0),
    "energetic": (None, 1.0, 0.8, 0.5), "party": (["#ff2ca8", "#19c3ff", "#9dff00"], 1.0, 0.9, 0.6), "hype": (None, 1.0, 1.0, 0.7),
    "intense": (None, 1.0, 0.8, 0.7), "aggressive": (["#ff1e1e", "#ffffff"], 1.0, 0.9, 0.8), "club": (["#7a2cff", "#19c3ff", "#ff2ca8"], 1.0, 0.8, 0.6),
    "rock": (["#ff1e1e", "#ffb000"], 0.95, 0.7, 0.5), "festive": (["#ff1e1e", "#1ee86a", "#ffc44d"], 0.9, 0.6, 0.2),
    "bright": (["#fff3e6", "#ffd27a"], 1.0, None, None), "sunset": (["#ff6a00", "#ff2ca8", "#7a2cff"], None, None, None),
    "ocean": (["#1e56ff", "#00c2b2", "#19c3ff"], None, None, None), "fire": (["#ff1e1e", "#ff6a00", "#ffb000"], None, None, None),
    "gospel": (["#ffc44d", "#7a2cff", "#fff3e6"], 0.85, 0.4, 0.2), "metal": (["#ff1e1e", "#ffffff"], 1.0, 1.0, 0.9),
    "punk": (["#ff1e1e", "#ffe14d"], 1.0, 0.9, 0.8), "edm": (["#19c3ff", "#ff2ca8", "#9dff00"], 1.0, 1.0, 0.8),
    "techno": (["#ffffff", "#ff1e1e"], 1.0, 0.9, 0.9), "house": (["#7a2cff", "#ff2ca8", "#19c3ff"], 0.9, 0.7, 0.4),
    "jazz": (["#ffb000", "#c8102e", "#14226e"], 0.6, 0.15, 0.0), "acoustic": (["#ffb36b", "#ffc44d"], 0.6, 0.15, 0.0),
    "pop": (["#ff2ca8", "#19c3ff", "#ffe14d"], 0.9, 0.6, 0.3), "country": (["#ffb000", "#ff6a00", "#fff3e6"], 0.75, 0.3, 0.1),
    "ballad": (["#1e56ff", "#fff3e6"], 0.55, 0.15, 0.0), "hiphop": (["#ff1e1e", "#7a2cff", "#ffc44d"], 0.95, 0.6, 0.5),
    "rap": (["#ff1e1e", "#7a2cff", "#ffc44d"], 0.95, 0.6, 0.5), "indie": (["#ff8a1e", "#00c2b2"], 0.75, 0.4, 0.2),
    "cinematic": (["#14226e", "#ffc44d"], 0.8, 0.35, 0.1), "reggae": (["#1ee86a", "#ffe14d", "#ff1e1e"], 0.75, 0.3, 0.0),
    "christmas": (["#ff1e1e", "#1ee86a", "#fff3e6"], 0.8, 0.4, 0.0), "halloween": (["#ff6a00", "#7a2cff", "#9dff00"], 0.9, 0.6, 0.5),
    "romantic": (["#ff5fb8", "#c8102e"], 0.55, 0.15, 0.0),
}
SECTION_WORDS = {"intro": "intro", "intros": "intro", "verse": "verse", "verses": "verse", "prechorus": "build", "build": "build",
                 "builds": "build", "buildup": "build", "chorus": "drop", "choruses": "drop", "hook": "drop", "drop": "drop",
                 "drops": "drop", "bridge": "breakdown", "breakdown": "breakdown", "outro": "outro", "ending": "outro"}
SECTION_NAME = {"intro": "intro", "verse": "verses", "build": "builds", "drop": "choruses / drops", "breakdown": "bridge", "outro": "outro"}
FRONT_WARM, FRONT_COOL = "#ffd9b0", "#eef3ff"        # ~3200 K tungsten-warm, ~5600 K daylight
NUMBERS = {"one": 1, "two": 2, "four": 4, "eight": 8, "half": 0.5}


def _shade(h, how):
    r, g, b = hex_rgb(h)
    r, g, b = ((x * 0.55 for x in (r, g, b)) if how in ("deep", "dark") else (x + (1 - x) * 0.45 for x in (r, g, b)))
    return "#%02x%02x%02x" % tuple(int(round(min(1.0, max(0.0, x)) * 255)) for x in (r, g, b))


def _colour_word(w):
    return w if w in COLOURS else w[:-1] if w.endswith("s") and w[:-1] in COLOURS else None


def _colours(words, negated):
    """The colours named, in order, with "deep red" / "pale blue" shaded; "no blue" leaves blue out."""
    out = []
    for i, w in enumerate(words):
        c = _colour_word(w)
        if c and c not in negated:
            out.append(_shade(COLOURS[c], words[i - 1]) if i and words[i - 1] in SHADES else COLOURS[c])
    return list(dict.fromkeys(out))


def _scope(clause):
    """The section a clause is about ("chorus in gold", "gold on the chorus"), else None."""
    m = re.match(r"\s*(?:the\s+|a\s+|every\s+|each\s+)?([a-z]+)", clause)
    if m and m.group(1) in SECTION_WORDS:
        return SECTION_WORDS[m.group(1)]
    m = re.search(r"\b(?:on|for|in|during|at|through)\s+(?:the\s+|every\s+|each\s+|a\s+)?([a-z]+)", clause)
    if m and m.group(1) in SECTION_WORDS:
        return SECTION_WORDS[m.group(1)]
    words = re.findall(r"[a-z]+", clause)
    return next((SECTION_WORDS[w] for w in words if w in SECTION_WORDS), None) if len(words) <= 3 else None   # "dark verses"


def parse_vibe(text):
    """Plain words -> the brief the generator follows. Works offline; `understood` says back what it read.

    Reads moods and genres, colours (with "deep", "pale", "no blue"), per-section colour and level
    ("chorus in gold", "dark verses"), front light ("silhouette", "cool front"), strobes, movement and
    where the heads go ("beams into the air", "movers on the crowd"), blackouts before drops,
    how often the colour changes ("every bar"), punchy or smooth, and a level ("at 70%")."""
    t = (text or "").lower()
    t = re.sub(r"hip[ -]hop", "hiphop", t)
    t = re.sub(r"pre[ -]chorus", "prechorus", t)
    t = re.sub(r"build[ -]up", "buildup", t)
    words = re.findall(r"[a-z]+", t)
    v = {"palette": [], "energy": 0.85, "movement": 0.5, "strobe": 0.3, "build": "normal", "hits": True, "sections": {}, "levels": {},
         "front": FRONT_WARM, "blackout": False, "aim": "mix", "lead": False, "step": None, "punch": 0.75, "understood": []}
    said = v["understood"]
    negated = {_colour_word(w) or w for w in re.findall(r"\b(?:no|not|without|avoid|never)\s+(?:any\s+|more\s+)?([a-z]+)", t)}
    loose = []                                          # clauses not about one section: they colour the whole song
    for clause in re.split(r"[,.;:!?—–]|\bthen\b|\bbut\b|\bwhile\b", t):
        sec = _scope(clause)
        cw = re.findall(r"[a-z]+", clause)
        if not sec:
            loose += cw
            continue
        named_here = _colours(cw, negated)
        cols = named_here or next((list(MOODS[w][0]) for w in cw if w in MOODS and MOODS[w][0]), None)
        if cols:
            v["sections"][sec] = cols[:4]
            if named_here:                              # a mood word says itself below ("dark verses")
                said.append(f"{SECTION_NAME[sec]} in " + ", ".join(w for w in cw if _colour_word(w)))
        if re.search(r"\b(dark|dim|quiet|low|stripped|moody|intimate|soft)\b", clause):
            v["levels"][sec] = 0.55; said.append(f"dark {SECTION_NAME[sec]}")
        elif re.search(r"\b(big|huge|massive|bright|full|explode|everything|epic)\b", clause):
            v["levels"][sec] = 1.15; said.append(f"big {SECTION_NAME[sec]}")
    for i, w in enumerate(loose):
        if w not in MOODS or w in negated or (w in SHADES and i + 1 < len(loose) and _colour_word(loose[i + 1])):
            continue
        pal, e, mv, st = MOODS[w]
        if pal and not v["palette"]:
            v["palette"] = list(pal)
        v["energy"] = e if e is not None else v["energy"]
        v["movement"] = mv if mv is not None else v["movement"]
        v["strobe"] = st if st is not None else v["strobe"]
        if w not in said:
            said.append(w)
    named = _colours(loose, negated)
    if named:
        v["palette"] = list(dict.fromkeys(named + v["palette"]))[:4]
        said.append("colours: " + ", ".join(w for i, w in enumerate(loose) if _colour_word(w) and _colour_word(w) not in negated))
    if negated & set(COLOURS):
        v["palette"] = [c for c in v["palette"] if c not in {COLOURS[n] for n in negated if n in COLOURS}]
        said.append("no " + ", ".join(sorted(negated & set(COLOURS))))
    if "rainbow" in words:
        v["palette"] = ["#ff1e1e", "#ffb000", "#1ee86a", "#19c3ff", "#1e56ff", "#9b3dff"]; said.append("rainbow")
    if re.search(r"\b(monochrome|one colou?r|single colou?r)\b", t):
        v["palette"] = v["palette"][:1] or ["#1e56ff"]; said.append("one colour")
    if re.search(r"build(s|ing)? (up )?slow|slow(ly)? build|slow burn", t):
        v["build"] = "slow"; said.append("slow build")
    elif re.search(r"build(s|ing)? (up )?(fast|quick)|quick(ly)? build|fast build", t):
        v["build"] = "fast"; said.append("fast build")
    if re.search(r"hit (it )?hard|big drop|slam|explode|\bpunch\b", t):
        v["hits"], v["strobe"] = True, max(v["strobe"], 0.7); said.append("hit hard on the drop")
    if re.search(r"no strobe|without strobe|strobe[- ]free|no flash", t):
        v["strobe"], v["hits"] = 0.0, False; said.append("no strobe")
    elif "strobe" in words or "strobes" in words:
        v["strobe"] = max(v["strobe"], 0.6); said.append("strobe")
    if re.search(r"\b(still|static|no movement|no moving|no movers)\b", t):
        v["movement"] = 0.0; said.append("no movement")
    elif re.search(r"\b(sweep|sweeping|moving|movement|spin|wild)\b", t):
        v["movement"] = max(v["movement"], 0.8); said.append("lots of movement")
    if re.search(r"\b(subtle|low key|low-key|minimal)\b", t):
        v["energy"] = min(v["energy"], 0.6); said.append("subtle")
    if re.search(r"\b(crowd|audience)\b", t):
        v["aim"] = "crowd"; said.append("heads out over the crowd")
    elif re.search(r"\b(air|sky|haze|ceiling|up high)\b", t):
        v["aim"] = "air"; said.append("beams up into the air")
    elif re.search(r"\b(on the band|on the players|musicians)\b", t):
        v["aim"] = "band"; said.append("heads stay on the band")
    if re.search(r"\b(singer|vocalist|soloist|leader|frontman|frontwoman)\b", t):
        v["lead"] = True; said.append("a spot on the singer")
    if "silhouette" in t or re.search(r"no front|without front", t):
        v["front"] = None; said.append("silhouettes: no front light")
    elif re.search(r"(cool|cold|white|daylight) front|front[a-z ]{0,10}(cool|cold|daylight)", t):
        v["front"] = FRONT_COOL; said.append("cool white front light")
    if re.search(r"(black ?out|dark|cut|drop out)( right)? before", t):
        v["blackout"] = True; said.append("a blackout before each drop")
    m = re.search(r"every\s+(\d+|one|two|four|eight|half)?\s*(?:a\s+)?(beat|bar)s?", t)
    if m:
        n = float(NUMBERS.get(m.group(1), m.group(1) or 1))
        v["step"] = max(1, round(n * (4 if m.group(2) == "bar" else 1))); said.append(f"colour change every {m.group(0)[6:].strip()}")
    if re.search(r"\b(smooth|flowing|floaty|gentle|soft)\b", t):
        v["punch"] = 0.35; said.append("smooth")
    elif re.search(r"\b(punchy|snappy|tight|hard|aggressive)\b", t):
        v["punch"] = 1.0; said.append("punchy")
    m = re.search(r"(\d{1,3})\s*(?:%|percent)", t)
    if m:
        v["energy"] = int(m.group(1)) / 100; said.append(f"{m.group(1)}% level")
    if not v["palette"]:
        v["palette"] = ["#1e56ff", "#7a2cff", "#ff2ca8"]
    v["energy"] = max(0.2, min(1.0, v["energy"]))
    return v


def _brighter(h):
    r, g, b = hex_rgb(h)
    m = max(r, g, b) or 1
    return "#%02x%02x%02x" % tuple(int(min(1, x / m * 1.0 + 0.15) * 255) for x in (r, g, b))


# ---- lanes and generation -------------------------------------------------------------------------
def lanes_for(fixtures, profiles, stage):
    """One lane per role in the rig (front, wash, floor, movers, strobe), holding the lights that play it."""
    by = {}
    for fid, r in roles(fixtures, profiles, stage).items():
        by.setdefault(r, []).append(fid)
    return [{"id": "n" + uuid.uuid4().hex[:6], "name": ROLES[r][0], "group": None, "fixtures": by[r], "role": r,
             "generated": True, "clips": []} for r in ROLES if r in by]


def advice(lanes, vibe, stage):
    """What the rig is missing for this brief: [text, lighting position to add (Stage tab) or None]."""
    have = {ln["role"] for ln in lanes if ln.get("fixtures", True)}
    out = []
    if "front" not in have and vibe["front"]:
        out.append(["No front light: the band's faces will be dark. Add profiles on a front truss.", "front"])
    if "movers" not in have and vibe["movement"] >= 0.5:
        out.append(["No moving heads for the movement you asked for. Add a floor package of beams.", "floor"])
    if "strobe" not in have and vibe["hits"] and vibe["strobe"] >= 0.5:
        out.append(["No strobes or blinders: the washes will flash for the hits instead.", "blinders"])
    if "floor" not in have and len(vibe["palette"]) > 1:
        out.append(["A cyc or uplights would give the second colour a layer of its own.", "cyc"])
    if "movers" in have and not any(o["type"] in PLAYERS for o in stage["objects"]):
        out.append(["Put the band's instruments and mics on the stage so the heads know where the players are.", None])
    return out


def _clip(start, end, colors, level, fx=None, rate=1.0, frm=None, kind="look", size=0.9):
    return {"id": "k" + uuid.uuid4().hex[:7], "start": round(start, 3), "end": round(end, 3), "kind": kind,
            "colors": colors, "level": round(level, 3), "from": None if frm is None else round(frm, 3),
            "fx": fx, "rate": rate, "size": size}


FRONT = {"intro": 0.55, "verse": 0.75, "build": 0.8, "drop": 0.9, "breakdown": 0.6, "outro": 0.6}     # key light, by section


def generate(analysis, lanes, vibe):
    """Write clips into `lanes` for every section of the analysed song, in the spirit of `vibe`."""
    E, mv, st = vibe["energy"], vibe["movement"], vibe["strobe"]
    downbeats = analysis.get("downbeats") or []
    snares = ((analysis.get("stems") or {}).get("snare") or {}).get("hits") or []
    secs = analysis["sections"]
    beat = 60.0 / max(40.0, float(analysis.get("bpm") or 120))
    for lane in lanes:
        lane["clips"] = []
    for i, s in enumerate(secs):
        a, b, k, e = s["start"], s["end"], s["kind"], s["energy"]
        pal = vibe.get("sections", {}).get(k) or vibe["palette"]
        accent = [_brighter(pal[-1]), _brighter(pal[0])]
        lvl = min(1.0, E * (0.6 + 0.4 * e) * vibe.get("levels", {}).get(k, 1.0))
        into_drop = i + 1 < len(secs) and secs[i + 1]["kind"] == "drop" and k != "drop"
        if vibe.get("blackout") and into_drop:
            b = max(a + 0.5, b - beat)                  # the last beat before the drop is dark
        bars = [d for d in downbeats if a <= d < b]
        for lane in lanes:
            role, add = lane["role"], lane["clips"].append
            if role == "front":
                if vibe.get("front"):
                    f = FRONT.get(k, 0.7) * min(1.0, 0.5 + E * 0.6) * min(1.0, vibe.get("levels", {}).get(k, 1.0))
                    add(_clip(a, b, [vibe["front"]], 0.0 if k == "outro" else f, frm=(0.0 if i == 0 and k == "intro" else f if k == "outro" else None)))
                continue
            if role == "strobe":
                if k == "drop" and st > 0:
                    on_snare = [h for h in snares if a <= h < b]
                    if on_snare and st >= 0.4:         # hit with the real snare, thinned to stay under the cap
                        hits, gap = [], 0.34 if st >= 0.7 else 0.9
                        for h in on_snare:
                            if not hits or h - hits[-1] >= gap:
                                hits.append(h)
                    else:
                        hits = bars[:: (1 if st >= 0.7 else 2)] if st >= 0.4 else bars[:1]
                    for h in hits:
                        add(_clip(h, h + HIT_LEN, ["#ffffff"], 1.0, kind="hit"))
                elif k == "build" and st >= 0.4 and bars:
                    for h in bars[-2:]:
                        add(_clip(h, h + HIT_LEN, ["#ffffff"], 0.8, kind="hit"))
                continue
            if role == "movers":
                circle = "circle" if mv > 0.2 else None
                if k in ("intro", "outro", "breakdown"):
                    add(_clip(a, b, pal[:1], 0.3 * lvl, None, 0.125, frm=(0.0 if k == "intro" else None)))
                elif k == "verse":
                    add(_clip(a, b, pal[1:2] or pal, 0.5 * lvl, None, 0.25))
                elif k == "build":
                    add(_clip(a, b, pal, 0.8 * lvl, circle, 0.5 if vibe["build"] != "fast" else 1.0, frm=0.3 * lvl, size=0.6))
                else:
                    add(_clip(a, b, accent, lvl, circle if mv >= 0.8 else None, 0.5, size=0.5))
                continue
            if role == "floor":                        # the second layer: the palette turned one step, slower
                p2 = pal[1:] + pal[:1] if len(pal) > 1 else pal
                f = {"intro": 0.4, "verse": 0.55, "build": 0.7, "drop": 0.9, "breakdown": 0.45, "outro": 0.0}.get(k, 0.6) * lvl
                add(_clip(a, b, p2, f, frm=(0.0 if k == "intro" else 0.45 * lvl if k == "outro" else None)))
                continue
            # the stage wash (and lanes from older versions)
            if k == "intro":
                add(_clip(a, b, pal[:2], 0.35 * lvl, "wave", 0.25, frm=0.05))
            elif k == "verse":
                add(_clip(a, b, pal[:2], 0.6 * lvl, "wave" if mv > 0.3 else None, 0.25))
            elif k == "build":
                mid = a + (b - a) * (0.6 if vibe["build"] == "slow" else 0.4)
                add(_clip(a, mid, pal, 0.6 * lvl, "chase", 0.5, frm=0.3 * lvl))
                add(_clip(mid, b, pal, 0.9 * lvl, "chase", 1.0 if vibe["build"] != "fast" else 2.0, frm=0.6 * lvl))
            elif k == "drop":
                add(_clip(a, b, accent + pal[:1], lvl, "pulse" if E > 0.6 else "wave", 1.0 if E > 0.6 else 0.5))
                if vibe["hits"] and st > 0 and not any(x["role"] == "strobe" for x in lanes):
                    add(_clip(a, a + HIT_LEN, ["#ffffff"], 1.0, kind="hit"))
            elif k == "breakdown":
                add(_clip(a, b, pal[-1:], 0.3 * lvl, "wave", 0.25))
            else:                                     # outro: fade away
                add(_clip(a, b, pal[:2], 0.0, "wave", 0.25, frm=0.5 * lvl))
    for lane in lanes:
        lane["clips"].sort(key=lambda c: c["start"])
        if lane["role"] in ("wash", "floor"):          # the score does the moving now
            for c in lane["clips"]:
                if c["kind"] == "look":
                    c["fx"] = None
    return write_score(analysis, lanes, vibe)


STEP_BEATS = {"intro": 4, "verse": 2, "build": 1, "drop": 1, "breakdown": 4, "outro": 4}   # colour changes every n beats
ACCENT = {"intro": 0.15, "verse": 0.35, "build": 0.5, "drop": 0.85, "breakdown": 0.15, "outro": 0.1}
# Where the moving heads go in each kind of section, changing every n bars. Targets are named places
# (design.TARGETS) worked out for each head from where it hangs, so every head really lands there.
MOVES = {"intro": (["lead"], 8), "verse": (["band", "lead", "band", "drums"], 4), "build": (["centre", "band", "cross", "crowd"], 2),
         "breakdown": (["lead"], 8), "outro": (["band", "centre"], 8)}
DROP_MOVES = {"crowd": ["crowd", "cross"], "air": ["air", "crowd"], "band": ["band", "drums"], "mix": ["crowd", "air", "cross", "air"]}
ZOOM = {"air": 0.1, "crowd": 0.25, "cross": 0.25, "centre": 0.6, "band": 0.5, "lead": 0.35, "drums": 0.5}   # tight beams out, wide on the band
MOVE_TIME = 0.6                                       # seconds a head takes to get to its next place


def _near(sorted_times, t, tol):
    i = bisect.bisect_left(sorted_times, t - tol)
    return i < len(sorted_times) and sorted_times[i] <= t + tol


def moves_for(analysis, vibe):
    """[[t, target], ...]: where the heads go through the song, changing on bars (and guitar hits in a wild drop)."""
    if vibe["movement"] <= 0:
        return [[0.0, "band"]]
    beats = analysis.get("beats") or []
    bars = analysis.get("downbeats") or beats[::4]
    guitar = sorted(((analysis.get("stems") or {}).get("guitar") or {}).get("hits") or [])
    out = []
    for s in analysis["sections"]:
        a, b, k = s["start"], s["end"], s["kind"]
        if k == "drop":
            seq, every = DROP_MOVES.get(vibe.get("aim"), DROP_MOVES["mix"]), (1 if vibe["movement"] >= 0.8 else 2)
        else:
            seq, every = MOVES.get(k, (["band"], 4))
            if vibe.get("lead") and k == "verse":
                seq = ["lead", "band"]
            if vibe.get("aim") == "band":
                seq = [x if x not in ("crowd", "cross") else "band" for x in seq]
        sb = [d for d in bars if a < d < b]
        marks = [a] + sb[every - 1::every]
        if k == "drop" and vibe["movement"] >= 0.8:     # wild: also step on the guitar, never faster than a head can go
            for h in (g for g in guitar if a < g < b):
                if all(abs(h - m) >= 1.0 for m in marks):
                    marks.append(h)
        for j, t in enumerate(sorted(marks)):
            out.append([round(t, 3), seq[j % len(seq)]])
    return [m for i, m in enumerate(out) if i == 0 or m[1] != out[i - 1][1]]


def write_score(analysis, lanes, vibe):
    """A score for every lane: an event on every beat and every kick, lined up with the song's own times."""
    beats = analysis.get("beats") or []
    stems = analysis.get("stems") or {}
    kicks = sorted((stems.get("kick") or {}).get("hits") or [])
    bass = (stems.get("bass") or {}).get("level") or []
    energy = analysis.get("energy") or []
    at = lambda arr, t, step=0.25: arr[min(len(arr) - 1, int(t / step))] if arr else 0.5
    secs = analysis["sections"]
    sec_of = lambda t: next((s for s in secs if s["start"] <= t < s["end"]), secs[-1])
    events = sorted([(b, True) for b in beats] + [(k, False) for k in kicks if not _near(beats, k, 0.08)])
    punch = vibe.get("punch", 0.75) / 0.75
    score, count, ci = [], {}, 0
    for t, on_beat in events:
        s = sec_of(t)
        k = s["kind"]
        if on_beat:
            j = count[s["start"]] = count.get(s["start"], -1) + 1
            ci = j // (vibe.get("step") or STEP_BEATS.get(k, 2))
        kick = _near(kicks, t, 0.07)
        acc = min(0.95, ACCENT.get(k, 0.3) * punch * (1.0 if kick else 0.55))
        lv = 0.55 + 0.45 * max(at(bass, t), at(energy, t))
        if k == "build":                               # climb through the build
            lv *= 0.55 + 0.45 * (t - s["start"]) / max(0.1, s["end"] - s["start"])
        score.append([round(t, 3), ci, round(acc, 3), round(min(1.0, lv), 3), 1 if k == "drop" and vibe["movement"] > 0.2 else 0])
    moves = moves_for(analysis, vibe)
    for lane in lanes:
        lane["score"] = score if lane["role"] in ("wash", "floor") else []
        lane["moves"] = moves if lane["role"] == "movers" else []
    return lanes


def clean_clip(c, duration):
    start = max(0.0, min(duration, float(c.get("start", 0))))
    end = max(start + 0.05, min(duration + 600, float(c.get("end", start + 4))))
    fx = c.get("fx") if c.get("fx") in FX else None
    cols = [x for x in c.get("colors", []) if isinstance(x, str) and len(x) == 7 and x[0] == "#"][:6] or ["#ffffff"]
    num = lambda k, lo, hi, d: max(lo, min(hi, float(c[k]))) if c.get(k) is not None else d
    return {"id": str(c.get("id") or "k" + uuid.uuid4().hex[:7]), "start": round(start, 3), "end": round(end, 3),
            "kind": "hit" if c.get("kind") == "hit" else "look", "colors": cols, "level": num("level", 0, 1, 1.0),
            "from": num("from", 0, 1, None), "fx": fx, "rate": num("rate", 0.0625, 8, 1.0), "size": num("size", 0, 1, 0.9)}


# ---- playback --------------------------------------------------------------------------------------
class Player:
    """Where the timeline is: play, pause and seek from the transport."""
    def __init__(self):
        self.song, self.at, self.stamp, self.playing = None, 0.0, 0.0, False
        self.last_hit = {}

    def position(self, now=None):
        now = time.monotonic() if now is None else now
        return self.at + (now - self.stamp if self.playing else 0.0)

    def set(self, song, at, playing, now=None):
        self.song, self.at, self.playing = song, float(at), bool(playing)
        self.stamp = time.monotonic() if now is None else now
        self.last_hit = {}                             # after a seek, hits fire again


    def stop(self):
        self.playing = False


def beat_at(t, beats):
    """Fractional beat number at time t on the song's own beat grid."""
    if not beats:
        return t * 2.0
    i = bisect.bisect_right(beats, t) - 1
    if i < 0:
        return (t - beats[0]) / (beats[1] - beats[0]) if len(beats) > 1 else 0.0
    if i >= len(beats) - 1:
        step = beats[-1] - beats[-2] if len(beats) > 1 else 0.5
        return i + (t - beats[i]) / step
    return i + (t - beats[i]) / (beats[i + 1] - beats[i])


_times = {}                                          # score -> its times, for bisect (rebuilt when regenerated)


def _event(score, t, within=4.0):
    if not score:
        return None
    key = id(score)
    times = _times.get(key)
    if times is None or len(times) != len(score):
        times = _times[key] = [e[0] for e in score]
        if len(_times) > 64:
            _times.pop(next(iter(_times)))
    j = bisect.bisect_right(times, t) - 1
    return score[j] if j >= 0 and t - times[j] < within else None


def place(vals, moves, t, aims):
    """Point the moving heads where the moves say at t, easing from the last place over MOVE_TIME (in place).

    A move is [t, target] (each head to its own pan and tilt for that target, from `aims`) or, from
    older versions, [t, pan, tilt] (every head the same)."""
    j = bisect.bisect_right([m[0] for m in moves], t) - 1
    cur = moves[max(0, j)]
    prev = moves[j - 1] if j > 0 else cur
    p = min(1.0, max(0.0, (t - cur[0]) / MOVE_TIME)) if j >= 0 else 1.0
    p = p * p * (3 - 2 * p)
    for fid, v in vals.items():
        if len(cur) == 3:
            a, b = ((prev[1], prev[2]) if len(prev) == 3 else (cur[1], cur[2])), (cur[1], cur[2])
        elif fid in aims:
            a, b = aims[fid].get(prev[1], aims[fid][cur[1]]), aims[fid][cur[1]]
            v["zoom"] = ZOOM.get(cur[1], 0.5)
        else:
            continue
        v["pan"], v["tilt"] = a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p


def look_values(clip, ids, level, cols=None):
    """A look across fixtures: its colours spread over them, at `level`."""
    cols = cols or [hex_rgb(c) for c in clip["colors"]]
    out = {}
    for k, fid in enumerate(ids):
        r, g, bl = cols[k % len(cols)]
        out[fid] = {"dim": level, "r": r, "g": g, "b": bl}
    return out


# ---- automation: curves drawn over a lane, as in Ableton Live --------------------------------------
# A lane may carry curves for any of these; each is a list of breakpoints [t, value 0..1, bend], where
# bend shapes the segment that starts there (0 straight, -1..1 curved, "hold" keeps the value until the
# next point). Played back, they shape that lane's lights on top of its clips.
AUTO = {"dim": "Intensity", "hue": "Colour (hue)", "sat": "Saturation", "pan": "Pan", "tilt": "Tilt", "zoom": "Zoom", "speed": "Effect speed"}


def clean_auto(points, duration):
    """Whatever the window drew -> sorted breakpoints inside the song (at most 4000)."""
    out = {}
    for q in (points or [])[:4000]:
        try:
            t, v = float(q[0]), float(q[1])
            bend = q[2] if len(q) > 2 and q[2] == "hold" else max(-1.0, min(1.0, float(q[2]))) if len(q) > 2 else 0.0
        except (TypeError, ValueError, IndexError):
            continue
        if t != t or v != v:
            continue
        t = round(min(max(0.0, t), duration or 1e6), 3)
        out[t] = [t, round(min(1.0, max(0.0, v)), 4), bend]       # one point per moment: the last one drawn wins
    return [out[k] for k in sorted(out)]


def auto_at(points, t):
    """The curve's value at time t: flat before the first point and after the last."""
    if not points:
        return None
    if t <= points[0][0]:
        return points[0][1]
    i = bisect.bisect_right([p[0] for p in points], t) - 1
    if i >= len(points) - 1:
        return points[-1][1]
    (t0, v0, bend), (t1, v1, _) = points[i], points[i + 1]
    if bend == "hold":
        return v0
    x = (t - t0) / max(1e-6, t1 - t0)
    if bend:                                           # a curved segment: ease in (bend < 0) or out (bend > 0)
        x = x ** (2 ** (-bend * 2.5))
    return v0 + (v1 - v0) * x


def apply_auto(auto, vals, t):
    """Shape a lane's fixture values by its curves at time t (in place)."""
    a = {k: auto_at(p, t) for k, p in (auto or {}).items() if p}
    if not a or not vals:
        return
    for v in vals.values():
        if a.get("dim") is not None:
            v["dim"] = v.get("dim", 0.0) * a["dim"]
        if a.get("hue") is not None or a.get("sat") is not None:
            h, sat, val = colorsys.rgb_to_hsv(v.get("r", 1.0), v.get("g", 1.0), v.get("b", 1.0))
            if a.get("hue") is not None:
                h = (h + a["hue"]) % 1.0                # turn the colour wheel: 0 keeps the look's colours
            if a.get("sat") is not None:
                sat *= a["sat"]                         # towards white
            v["r"], v["g"], v["b"] = colorsys.hsv_to_rgb(h, sat, val)
        for k in ("pan", "tilt", "zoom"):
            if a.get(k) is not None:
                v[k] = a[k]


def speed_of(auto, t):
    """The effect-speed curve as a multiplier: 0.5 is normal, 0 a quarter, 1 four times."""
    x = auto_at((auto or {}).get("speed"), t)
    return 1.0 if x is None else 2 ** ((x - 0.5) * 4)


def render(tl, lanes_fixtures, t, now, player, fxr, dt, aims=None):
    """{fixture id: attributes} for the timeline at time t (only the fixtures its clips light)."""
    out = {}
    beats = tl["analysis"].get("beats") or []
    b = beat_at(t, beats)
    for lane in tl["lanes"]:
        ids = lanes_fixtures.get(lane["id"], [])
        if not ids:
            continue
        look = next((c for c in lane["clips"] if c["kind"] == "look" and c["start"] <= t < c["end"]), None)
        if look:
            p = (t - look["start"]) / max(1e-3, look["end"] - look["start"])
            lvl = look["level"] if look["from"] is None else look["from"] + (look["level"] - look["from"]) * p
            cols = [hex_rgb(c) for c in look["colors"]]
            ev = _event(lane.get("score"), t)
            vals = {}
            if ev:                                     # the score: this beat's colour, level and punch
                tb, ci, acc, lv, sp = ev
                level = lvl * lv * ((1 - acc) + acc * math.exp(-(t - tb) / 0.16))
                for k, fid in enumerate(ids):
                    r, g, bl = cols[(ci + (k if sp else 0)) % len(cols)]
                    vals[fid] = {"dim": level, "r": r, "g": g, "b": bl}
            else:
                vals = look_values(look, ids, lvl, cols)
            if lane.get("moves"):                      # first the heads' places, so a circle turns around them
                place(vals, lane["moves"], t, aims or {})
            if not ev and look["fx"]:
                fxr.apply({"type": look["fx"], "fixtures": ids, "rate": look["rate"] * speed_of(lane.get("auto"), t), "spread": 1.0, "size": look["size"],
                           "colors": look["colors"]}, vals, b, dt, now, ("tl", lane["id"]))
            apply_auto(lane.get("auto"), vals, t)
            out.update(vals)
        hit = next((c for c in lane["clips"] if c["kind"] == "hit" and c["start"] <= t < c["start"] + HIT_LEN), None)
        if hit:
            key = (lane["id"], hit["id"])
            if key not in player.last_hit and now - max(player.last_hit.values(), default=-9) >= FLASH_GAP:
                player.last_hit[key] = now
            if key in player.last_hit:
                env = math.exp(-(now - player.last_hit[key]) / 0.12) * hit["level"]
                col = hex_rgb(hit["colors"][0])
                for fid in ids:
                    v = out.setdefault(fid, {"dim": 0.0})
                    v["dim"] = max(v.get("dim", 0.0), env)
                    v["r"], v["g"], v["b"] = col
    if len(player.last_hit) > 512:                    # forget hits long gone
        player.last_hit = {k: v for k, v in player.last_hit.items() if now - v < 5}
    return out
