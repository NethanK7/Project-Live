"""Song timelines: lighting written against a song's own time, generated from the music and a vibe.

    1. analyse   the song's audio -> beats, energy, sections (conductor/recognition/music/analysis.py)
    2. vibe      plain words -> palette, energy, movement, strobe, how it builds   (parse_vibe)
    3. generate  one lane per fixture group, clips for every section             (generate)
    4. edit      move, stretch, recolour, add or delete clips in the app
    5. play      from the transport; effects run on the song's real beats

A clip:  {"id", "start", "end", "kind": "look" | "hit", "colors": [hex], "level": 0..1,
          "from": 0..1 | None (ramp from this level to `level` across the clip), "fx": type | None,
          "rate": cycles per beat, "size": 0..1}
A hit is a short flash accent (a strobe on the drop); hits are capped at 3 a second like every flash.

Under the clips, Generate writes a score for each lane, so the lighting moves on every beat:
    lane["score"] = [[t, colour index, accent, level, spread], ...]   one per beat, plus every kick off the beat
    lane["moves"] = [[t, pan, tilt], ...]                             moving heads, stepping on guitar hits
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

from .fx import FLASH_GAP, FX, hex_rgb

KINDS = ("intro", "verse", "build", "drop", "breakdown", "outro")
HIT_LEN = 0.4

# ---- the vibe: plain words -> settings ------------------------------------------------------------
COLOURS = {
    "red": "#ff1e1e", "crimson": "#c8102e", "orange": "#ff6a00", "amber": "#ffb000", "gold": "#ffc44d", "yellow": "#ffe14d",
    "green": "#1ee86a", "lime": "#9dff00", "teal": "#00c2b2", "cyan": "#19c3ff", "aqua": "#19e3ff", "blue": "#1e56ff",
    "navy": "#14226e", "indigo": "#3a1aff", "purple": "#7a2cff", "violet": "#9b3dff", "magenta": "#ff2ca8", "pink": "#ff5fb8",
    "white": "#fff3e6", "uv": "#5a00ff",
}
MOODS = {     # word -> (palette, energy, movement, strobe)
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
}


def parse_vibe(text):
    """Plain words -> {palette, energy, movement, strobe, build, hits, understood}. Works offline."""
    t = (text or "").lower()
    words = re.findall(r"[a-z]+", t)
    v = {"palette": [], "energy": 0.85, "movement": 0.5, "strobe": 0.3, "build": "normal", "hits": True, "understood": []}
    said = v["understood"]
    for w in words:
        if w in MOODS:
            pal, e, mv, st = MOODS[w]
            if pal and not v["palette"]:
                v["palette"] = list(pal)
            v["energy"] = e if e is not None else v["energy"]
            v["movement"] = mv if mv is not None else v["movement"]
            v["strobe"] = st if st is not None else v["strobe"]
            said.append(w)
    named = [COLOURS[w] for w in words if w in COLOURS]
    if named:
        v["palette"] = list(dict.fromkeys(named + v["palette"]))[:4]
        said.append("colours: " + ", ".join(w for w in words if w in COLOURS))
    if re.search(r"build(s|ing)? (up )?slow|slow(ly)? build|slow burn", t):
        v["build"] = "slow"; said.append("slow build")
    elif re.search(r"build(s|ing)? (up )?fast|quick(ly)? build|fast build", t):
        v["build"] = "fast"; said.append("fast build")
    if re.search(r"hit (it )?hard|big drop|slam|explode|punch", t):
        v["hits"], v["strobe"] = True, max(v["strobe"], 0.7); said.append("hit hard on the drop")
    if re.search(r"no strobe|without strobe|strobe[- ]free|no flash", t):
        v["strobe"], v["hits"] = 0.0, False; said.append("no strobe")
    elif "strobe" in words:
        v["strobe"] = max(v["strobe"], 0.6); said.append("strobe")
    if re.search(r"\b(still|static|no movement|no moving)\b", t):
        v["movement"] = 0.0; said.append("no movement")
    elif re.search(r"\b(sweep|sweeping|moving|movement|spin)\b", t):
        v["movement"] = max(v["movement"], 0.8); said.append("lots of movement")
    if re.search(r"\b(subtle|low key|low-key|minimal)\b", t):
        v["energy"] = min(v["energy"], 0.6); said.append("subtle")
    if not v["palette"]:
        v["palette"] = ["#1e56ff", "#7a2cff", "#ff2ca8"]
    v["energy"] = max(0.3, min(1.0, v["energy"]))
    return v


def _brighter(h):
    r, g, b = hex_rgb(h)
    m = max(r, g, b) or 1
    return "#%02x%02x%02x" % tuple(int(min(1, x / m * 1.0 + 0.15) * 255) for x in (r, g, b))


# ---- lanes and generation -------------------------------------------------------------------------
def lanes_for(groups, fixtures, profiles):
    """One lane per group, with a role from its fixtures: movers, strobe, wash."""
    kind = {f["id"]: profiles[f["profile"]]["kind"] for f in fixtures}
    lanes = []
    for g in groups or [{"id": None, "name": "All", "fixtures": [f["id"] for f in fixtures]}]:
        ks = [kind.get(i) for i in g["fixtures"] if i in kind]
        if not ks:
            continue
        role = "movers" if ks.count("mover") * 2 >= len(ks) else "strobe" if ks.count("strobe") * 2 >= len(ks) else "wash"
        lanes.append({"id": "n" + uuid.uuid4().hex[:6], "name": g["name"], "group": g["id"], "role": role, "clips": []})
    return lanes


def _clip(start, end, colors, level, fx=None, rate=1.0, frm=None, kind="look", size=0.9):
    return {"id": "k" + uuid.uuid4().hex[:7], "start": round(start, 3), "end": round(end, 3), "kind": kind,
            "colors": colors, "level": round(level, 3), "from": None if frm is None else round(frm, 3),
            "fx": fx, "rate": rate, "size": size}


def generate(analysis, lanes, vibe):
    """Write clips into `lanes` for every section of the analysed song, in the spirit of `vibe`."""
    pal, E = vibe["palette"], vibe["energy"]
    accent = [_brighter(pal[-1]), _brighter(pal[0])]
    mv, st = vibe["movement"], vibe["strobe"]
    downbeats = analysis.get("downbeats") or []
    snares = ((analysis.get("stems") or {}).get("snare") or {}).get("hits") or []
    for lane in lanes:
        lane["clips"] = []
    for s in analysis["sections"]:
        a, b, k, e = s["start"], s["end"], s["kind"], s["energy"]
        lvl = E * (0.6 + 0.4 * e)
        bars = [d for d in downbeats if a <= d < b]
        for lane in lanes:
            role, add = lane["role"], lane["clips"].append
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
                if k in ("intro", "outro", "breakdown"):
                    add(_clip(a, b, pal[:1], 0.25 * lvl, "sweep" if mv > 0.2 else None, 0.125, frm=(0.0 if k == "intro" else None)))
                elif k == "verse":
                    add(_clip(a, b, pal[1:2] or pal, 0.45 * lvl, "sweep" if mv > 0.2 else None, 0.25))
                elif k == "build":
                    add(_clip(a, b, pal, 0.8 * lvl, "circle" if mv > 0.2 else None, 0.5 if vibe["build"] != "fast" else 1.0, frm=0.3 * lvl))
                else:
                    add(_clip(a, b, accent, lvl, "circle" if mv > 0.2 else None, 0.5 if mv < 0.8 else 1.0))
                continue
            # wash and pars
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
        if lane["role"] == "wash":                     # the score does the moving now
            for c in lane["clips"]:
                if c["kind"] == "look":
                    c["fx"] = None
    return write_score(analysis, lanes, vibe)


STEP_BEATS = {"intro": 4, "verse": 2, "build": 1, "drop": 1, "breakdown": 4, "outro": 4}   # colour changes every n beats
ACCENT = {"intro": 0.15, "verse": 0.35, "build": 0.5, "drop": 0.85, "breakdown": 0.15, "outro": 0.1}
# Where the generated show points the heads (pan, tilt) in real travel (540° / 270°; 0.5 = straight down):
# over the band, out over the crowd, a little left and right, fanned
POSITIONS = [(0.5, 0.58), (0.46, 0.62), (0.54, 0.62), (0.5, 0.66), (0.43, 0.6), (0.57, 0.6)]


def _near(sorted_times, t, tol):
    i = bisect.bisect_left(sorted_times, t - tol)
    return i < len(sorted_times) and sorted_times[i] <= t + tol


def write_score(analysis, lanes, vibe):
    """A score for every lane: an event on every beat and every kick, lined up with the song's own times."""
    beats = analysis.get("beats") or []
    stems = analysis.get("stems") or {}
    kicks = sorted((stems.get("kick") or {}).get("hits") or [])
    guitar = sorted((stems.get("guitar") or {}).get("hits") or [])
    bass = (stems.get("bass") or {}).get("level") or []
    energy = analysis.get("energy") or []
    at = lambda arr, t, step=0.25: arr[min(len(arr) - 1, int(t / step))] if arr else 0.5
    secs = analysis["sections"]
    sec_of = lambda t: next((s for s in secs if s["start"] <= t < s["end"]), secs[-1])
    events = sorted([(b, True) for b in beats] + [(k, False) for k in kicks if not _near(beats, k, 0.08)])
    score, count, ci = [], {}, 0
    for t, on_beat in events:
        s = sec_of(t)
        k = s["kind"]
        if on_beat:
            j = count[s["start"]] = count.get(s["start"], -1) + 1
            ci = j // STEP_BEATS.get(k, 2)
        kick = _near(kicks, t, 0.07)
        acc = ACCENT.get(k, 0.3) * (1.0 if kick else 0.55)
        lv = 0.55 + 0.45 * max(at(bass, t), at(energy, t))
        if k == "build":                               # climb through the build
            lv *= 0.55 + 0.45 * (t - s["start"]) / max(0.1, s["end"] - s["start"])
        score.append([round(t, 3), ci, round(acc, 3), round(min(1.0, lv), 3), 1 if k == "drop" and vibe["movement"] > 0.2 else 0])
    moves, p = [], 0
    for t in sorted(set(guitar) | {round(b, 3) for i, b in enumerate(beats) if i % 4 == 0 and sec_of(b)["kind"] == "drop"}):
        p = (p + 1) % len(POSITIONS)
        moves.append([round(t, 3), *POSITIONS[p]])
    for lane in lanes:
        lane["score"] = score if lane["role"] == "wash" else []
        lane["moves"] = moves if lane["role"] == "movers" and vibe["movement"] > 0 else []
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


def _aim(moves, t):
    """Where the moving heads point at t: easing from the last move to the current one over 0.3 s."""
    times = [m[0] for m in moves]
    j = bisect.bisect_right(times, t) - 1
    if j < 0:
        return moves[0][1], moves[0][2]
    prev = moves[j - 1] if j > 0 else moves[j]
    p = min(1.0, (t - moves[j][0]) / 0.3)
    p = p * p * (3 - 2 * p)
    return prev[1] + (moves[j][1] - prev[1]) * p, prev[2] + (moves[j][2] - prev[2]) * p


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


def render(tl, lanes_fixtures, t, now, player, fxr, dt):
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
                if look["fx"]:
                    fxr.apply({"type": look["fx"], "fixtures": ids, "rate": look["rate"] * speed_of(lane.get("auto"), t), "spread": 1.0, "size": look["size"],
                               "colors": look["colors"]}, vals, b, dt, now, ("tl", lane["id"]))
            mv = lane.get("moves")
            if mv:
                pan, tilt = _aim(mv, t)
                for v in vals.values():
                    v["pan"], v["tilt"] = pan, tilt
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
