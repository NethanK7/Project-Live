"""The lighting console. Built like a real one:

    patch        fixtures from the library at a universe + address           rig.py, profiles.py
    groups       named selections of fixtures
    programmer   what the operator is setting by hand: it wins over everything until cleared
    cue lists    recorded looks with fade / delay / follow times, each with GO / BACK / release and
                 a fader; a list can chase, stepping every N beats                      playback.py
    effects      wave, chase, pulse, sparkle, strobe, rainbow, colour chase, circle, sweep     fx.py
    beat         tempo tapped or typed; a step sequencer plays patterns on it       fx.py
    outputs      each universe to Art-Net, sACN or a USB DMX interface                  outputs.py
    timelines    a song analysed (beats, sections, energy), lighting generated from a vibe in
                 plain words, edited on lanes, played from the transport               timeline.py

Every frame (40 a second) the layers are merged, lowest first:
    fixture defaults -> cue lists (intensity: highest wins, scaled by the list's fader; colour and
    position: the list that went last wins) -> the song's timeline -> the sequencer -> the band, part
    by part (kick, snare, hats, bass, guitar, vocals; react.py) -> the programmer -> the music (the
    brightness breathes with the band) -> flash -> grand master -> blackout
then each fixture's values are encoded for its profile and sent, universe by universe.

The show follows the song: each section (verse, chorus, bridge...) can call a cue of the first list,
per song if you like, and a chorus hits the lights as it lifts.
"""
import json
import math
from pathlib import Path
import threading
import time
import uuid

from ...model import songs as songlib
from project_framework.kits.audio.analysis import analyse, sections_from_cues
from project_framework.kits.audio.live import LiveStems
from project_framework.kits.audio.stems import STEP as STEM_STEP, eq as eq_bands, stems
from .fx import FLASH_GAP, FX, FX_LABEL, Clock, FxRunner, Sequencer, clean_fx, hex_rgb
from project_framework.kits.dmx.outputs import Outputs, clean_output, discover, ports, rdm_discover
from .playback import Playback
from .react import ACTIONS as REACT_ACTIONS, PARTS, React, clean_eq, clean_rules
from project_framework.kits.dmx.profiles import ATTRS, BUILTIN, clean_profile, footprint
from project_framework.kits.dmx.rig import UNIVERSES, clashes, clean_fixture, defaults, encode, match_found, next_address, shown
from .stage import clean_stage
from .design import ROLES, aims as head_aims, roles
from .timeline import AUTO, Player, advice, clean_auto, beat_at, clean_clip, generate, lanes_for, parse_vibe, render as render_timeline

FPS = 40
KINDS = ("verse", "chorus", "bridge", "other")
STARTER_LOOKS = [            # the first cue list of a new show (and of a show from before cue lists)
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
OLD_TYPES = {"rgb": "rgb", "drgb": "drgb", "rgbw": "rgbw", "rgba": "rgba", "dimmer": "dimmer", "mover": "mover"}
OLD_FX = {"chase": "chase", "wave": "wave", "pulse": "pulse", "rainbow": "rainbow", "sparkle": "sparkle",
          "strobe": "strobe", "circle": "circle"}


def section_kind(name):
    n = (name or "").lower()
    for kind in ("chorus", "bridge", "verse"):
        if kind in n and not n.startswith("pre"):
            return kind
    return "verse" if n.startswith("pre") else "other"


def _num(v, lo, hi, d):
    try:
        return min(hi, max(lo, float(v)))
    except (TypeError, ValueError):
        return d


def _id(prefix):
    return prefix + uuid.uuid4().hex[:8]


# ---- the show file ------------------------------------------------------------------------------
def look_to_cue(look, fixtures):
    """A look from before cue lists (a palette spread over the fixtures) -> a cue."""
    cols = [hex_rgb(c) for c in look.get("colors") or ["#ffffff"]]
    values = {}
    for i, f in enumerate(fixtures):
        r, g, b = cols[i % len(cols)]
        v = {"dim": float(look.get("level", 1.0)), "r": r, "g": g, "b": b}
        if look.get("pos"):
            v["pan"], v["tilt"] = look["pos"]
        values[str(f["id"])] = v
    fx = []
    if look.get("fx") in OLD_FX:
        fx.append({"type": OLD_FX[look["fx"]], "fixtures": [f["id"] for f in fixtures], "rate": look.get("speed", 1.0),
                   "spread": 1.0, "size": 0.9 if look["fx"] != "pulse" else 0.7, "colors": look.get("colors", [])})
    return {"id": _id("c"), "name": look["name"], "values": values, "fx": fx, "fade": None, "delay": 0.0, "follow": None}


def upgrade(old):
    """A lighting.json from before version 2 (groups of identical fixtures, looks) -> the new show."""
    fixtures, groups, fid = [], [], 1
    for gi, g in enumerate(old.get("groups") or ([old["rig"]] if old.get("rig") else [{"name": "Wash", "count": 8, "start": 1, "type": "rgb", "universe": 0}])):
        prof = OLD_TYPES.get(g.get("type"), "rgb")
        size = footprint(next(p for p in BUILTIN if p["id"] == prof))
        ids = []
        count = int(_num(g.get("count"), 1, 128, 8))
        for k in range(count):
            fixtures.append({"id": fid, "name": f"{g.get('name', 'Group')} {k + 1}", "profile": prof,
                             "universe": int(_num(g.get("universe"), 0, 15, 0)) + 1, "address": int(_num(g.get("start"), 1, 512, 1)) + k * size,
                             "x": (k + 0.5) / count, "y": 0.25 + 0.5 * gi / max(1, len(old.get("groups") or [1]))})
            ids.append(fid)
            fid += 1
        groups.append({"id": f"g{gi + 1}", "name": g.get("name", f"Group {gi + 1}"), "fixtures": ids})
    looks = old.get("looks") or STARTER_LOOKS
    out = old.get("output") or {}
    outputs = {}
    for u in sorted({f["universe"] for f in fixtures}):
        base = int(_num(out.get("universe"), 0, 32767, 0))
        outputs[str(u)] = {"protocol": out.get("protocol", "off"), "host": out.get("host", ""),
                           "address": base + u - 1, "sacn": max(1, base + u - 1), "priority": 100, "device": ""}
    return {
        "version": 2, "profiles": [], "fixtures": fixtures, "groups": groups,
        "cuelists": [{"id": "looks", "name": "Looks", "cues": [look_to_cue(l, fixtures) for l in looks],
                      "chase": {"on": False, "beats": 1}, "loop": True, "fader": 1.0}],
        "sequencer": {"on": False, "steps": 16, "per_beat": 4, "tracks": []},
        "outputs": outputs,
        "tempo": {"source": "manual", "bpm": 120.0},
        "master": _num(old.get("master"), 0, 1, 1.0), "reactive": _num(old.get("reactive"), 0, 1, 0.5),
        "fade": _num(old.get("fade"), 0, 20, 1.5), "follow": bool(old.get("follow", True)), "listen": bool(old.get("listen", True)),
        "map": {**{"verse": "Cool", "chorus": "Bright", "bridge": "Worship", "other": "Ambient"}, **(old.get("map") or {})},
        "song_map": old.get("song_map") or {},
    }


QUANTIZE = {"none": 0, "beat": 1, "bar": 4}        # Session launches wait for the next one of these (in beats)

class Lights:
    def __init__(self, show, publish=lambda msg: None):
        self.show, self.publish = show, publish
        self.lock = threading.RLock()
        p = self._path()
        saved = json.loads(p.read_text()) if p.exists() else {}
        self.cfg = saved if saved.get("version") == 2 else upgrade(saved)
        self._clean()
        self.clock = Clock(self.cfg["tempo"])
        self.fxr, self.seq, self.outputs = FxRunner(), Sequencer(), Outputs()
        self.pb = {cl["id"]: Playback() for cl in self.cfg["cuelists"]}
        self.programmer, self.prog_fx = {}, []
        self.session, self.queued = {}, []   # Session view: {group id: cue id} playing; [(beat, group, cue)] waiting for it
        self.blackout = False
        self.hit = 0.0                       # the Flash button and a chorus lift, falling away
        self.react, self.ears, self._tl_last = React(), LiveStems(), None
        self.last_flash = 0.0
        self.values = {}                     # the last frame: fixture id -> attributes
        self._pending = []                   # lists to step after this frame (follow, chase)
        self.monitor, self.nodes, self.ports, self.error = None, [], ports(), ""
        self.rdm, self.scanning = [], False  # lights that answered RDM on the last scan
        self.player, self.tl_open, self.analysing = Player(), None, set()
        self._stop = threading.Event()
        self._dirty = 0.0
        self._aims = None                    # moving heads' pan/tilt for each place on stage (aims())
        main = self.cfg["cuelists"][0]
        start = next((i for i, c in enumerate(main["cues"]) if c["name"] == "Ambient"), 0 if main["cues"] else None)
        if start is not None:
            self.pb[main["id"]].go(main["cues"][start], start, 0.0, time.monotonic())
        if saved.get("version") != 2:            # a new show, or one from before cue lists: write it out
            if saved:
                p.with_name("lighting.v1.json").write_text(json.dumps(saved, indent=1))   # keep the old file
            self._save()

    # ---- storage --------------------------------------------------------------------------------
    @staticmethod
    def _path():
        return songlib.SONG_DIR.parent / "lighting.json"

    def _save(self):
        self._path().write_text(json.dumps(self.cfg, indent=1))

    def _clean(self):
        c = self.cfg
        c["profiles"] = [p for p in (clean_profile(p, ()) for p in c.get("profiles", [])) if p]
        profiles = self.profiles()
        c["fixtures"] = [clean_fixture(f, profiles, int(f.get("id", i + 1))) for i, f in enumerate(c.get("fixtures", []))]
        ids = {f["id"] for f in c["fixtures"]}
        c["groups"] = [{"id": str(g.get("id") or _id("g")), "name": str(g.get("name", "Group"))[:32],
                        "fixtures": [i for i in g.get("fixtures", []) if i in ids]} for g in c.get("groups", [])]
        c.setdefault("cuelists", [])
        if not c["cuelists"]:
            c["cuelists"].append({"id": "looks", "name": "Looks", "cues": [], "chase": {"on": False, "beats": 1}, "loop": True, "fader": 1.0})
        for cl in c["cuelists"]:
            cl.setdefault("chase", {"on": False, "beats": 1}); cl.setdefault("loop", True); cl.setdefault("fader", 1.0)
            for cue in cl["cues"]:
                cue["fx"] = [x for x in (clean_fx(f, ids) for f in cue.get("fx", [])) if x]
        c["outputs"] = {k: clean_output(v, int(k)) for k, v in c.get("outputs", {}).items() if str(k).isdigit()}
        c["react"] = clean_rules(c.get("react"), {g["id"] for g in c["groups"]})
        c["eq"] = clean_eq(c.get("eq"), {g["id"] for g in c["groups"]})
        c.setdefault("timelines", {})
        c.setdefault("listen", True)
        c["offset"] = round(_num(c.get("offset"), -500, 500, 0))
        c.pop("tl_follow", None)                   # from when the AI followed the band
        if c.get("tempo", {}).get("source") not in ("tap", "manual"):
            c["tempo"] = {"source": "manual", "bpm": float(c.get("tempo", {}).get("bpm") or 120.0)}
        st = c.get("stage") or {}
        if st.get("preset") == "club" and not st.get("objects"):
            st = {**st, "preset": ""}              # the empty default saved before the designer: never designed
        c["stage"] = clean_stage(st)
        if c.get("quantize") not in QUANTIZE:
            c["quantize"] = "bar"

    def profiles(self):
        return {**{p["id"]: p for p in BUILTIN}, **{p["id"]: p for p in self.cfg["profiles"]}}

    def _changed(self, save=True, slider=False):
        self._aims = None                        # the rig or the stage may have moved
        if slider:
            self._dirty = time.monotonic()       # a slider sends every step of a drag: save once it rests
        elif save:
            self._save()
        self.show.changed()

    def _list(self, lid):
        cl = next((x for x in self.cfg["cuelists"] if x["id"] == lid), None)
        if not cl:
            raise ValueError("No such cue list")
        return cl

    # ---- playback -------------------------------------------------------------------------------
    def go(self, lid=None, cue=None, fade=None):
        """GO: the next cue of the list, or the cue given (id, name or number from 1)."""
        with self.lock:
            cl = self._list(lid or self.cfg["cuelists"][0]["id"])
            if not cl["cues"]:
                return
            pb = self.pb[cl["id"]]
            if cue is None:
                i = 0 if pb.index is None else pb.index + 1
                if i >= len(cl["cues"]):
                    if not cl["loop"]:
                        return
                    i = 0
            else:
                i = next((k for k, c in enumerate(cl["cues"]) if cue in (c["id"], c["name"])), None)
                if i is None and str(cue).isdigit() and 1 <= int(cue) <= len(cl["cues"]):
                    i = int(cue) - 1
                if i is None:
                    raise ValueError(f"No cue “{cue}” in {cl['name']}")
            pb.go(cl["cues"][i], i, self.cfg["fade"], time.monotonic(), fade)
        self.show.changed()

    def back(self, lid):
        with self.lock:
            cl = self._list(lid)
            pb = self.pb[cl["id"]]
            if pb.index:
                pb.go(cl["cues"][pb.index - 1], pb.index - 1, self.cfg["fade"], time.monotonic())
        self.show.changed()

    def release(self, lid):
        with self.lock:
            self.pb[self._list(lid)["id"]].release(self.cfg["fade"])
        self.show.changed()

    def set_look(self, name, by="operator"):
        """Go to the cue called `name` (the first list that has one). Used by remotes, OSC and the song."""
        with self.lock:
            for cl in self.cfg["cuelists"]:
                i = next((k for k, c in enumerate(cl["cues"]) if c["name"] == name), None)
                if i is not None:
                    if self.pb[cl["id"]].index == i:
                        return
                    self.pb[cl["id"]].go(cl["cues"][i], i, self.cfg["fade"], time.monotonic())
                    break
            else:
                return
        if by == "section":
            self.show.say(f"Lights: {name}", "light")
        self.show.changed()

    def on_section(self, section, song_id=None):
        """The slide on Program moved into a section: call its cue."""
        if self.cfg["follow"] and section:
            kind = section_kind(section)
            main = self.cfg["cuelists"][0]
            was = self.pb[main["id"]].index
            name = self.cfg["song_map"].get(song_id, {}).get(kind) or self.cfg["map"].get(kind)
            if name:
                self.set_look(name, by="section")
            if kind == "chorus" and self.pb[main["id"]].index != was:
                self._flash(0.6)                       # the band lifts into the chorus: hit it

    # ---- the programmer -------------------------------------------------------------------------
    def prog(self, fixtures, values):
        """Set attributes of the selected fixtures by hand (values 0..1, colour as "r", "g", "b" or "hex")."""
        ok = {f["id"] for f in self.cfg["fixtures"]}
        vals = {k: _num(v, 0, 1, 0) for k, v in (values or {}).items() if k in ATTRS}
        if isinstance((values or {}).get("hex"), str):
            vals["r"], vals["g"], vals["b"] = hex_rgb(values["hex"])
        with self.lock:
            for fid in fixtures:
                if fid in ok:
                    self.programmer.setdefault(fid, {}).update(vals)
        self.show.changed()

    def prog_clear(self):
        with self.lock:
            self.programmer, self.prog_fx = {}, []
        self.show.changed()

    def prog_fx_add(self, fx):
        with self.lock:
            f = clean_fx(fx, {x["id"] for x in self.cfg["fixtures"]})
            if f and f["fixtures"]:
                self.prog_fx.append(f)
        self.show.changed()

    def prog_fx_remove(self, index):
        with self.lock:
            if 0 <= index < len(self.prog_fx):
                self.prog_fx.pop(index)
        self.show.changed()

    def record(self, lid, name=None, cue=None):
        """Store what is on stage now as a new cue, or merge the programmer into an existing cue."""
        with self.lock:
            cl = self._list(lid)
            if cue:
                c = next((c for c in cl["cues"] if c["id"] == cue), None)
                if not c:
                    raise ValueError("No such cue")
                for fid, v in self.programmer.items():
                    c["values"].setdefault(str(fid), {}).update(v)
                c["fx"] += [dict(f) for f in self.prog_fx]
                pb = self.pb[cl["id"]]
                if pb.index is not None and cl["cues"][pb.index] is c:
                    pb.go(c, pb.index, 0.0, time.monotonic(), fade=0.0)
            else:
                stage = self._compose(0.0, time.monotonic(), live=False)
                values = {str(fid): {k: round(x, 4) for k, x in v.items()} for fid, v in stage.items() if v.get("dim", 0) > 0.001}
                names = {c["name"] for c in cl["cues"]}
                name = (name or "").strip()[:40] or f"Cue {len(cl['cues']) + 1}"
                while name in names:
                    name += "+"
                cl["cues"].append({"id": _id("c"), "name": name, "values": values, "fx": [dict(f) for f in self.prog_fx],
                                   "fade": None, "delay": 0.0, "follow": None})
        self._changed()

    # ---- editing the show ---------------------------------------------------------------------
    def cues_fill(self, lid):
        """Fixtures that a list's cues never mention join every cue, copying a fixture of the same kind
        already in it (or any fixture in it): lights added after the looks were made stop being dark."""
        with self.lock:
            cl, profiles = self._list(lid), self.profiles()
            kind = {f["id"]: profiles[f["profile"]].get("model", profiles[f["profile"]]["kind"]) for f in self.cfg["fixtures"]}
            n = 0
            for c in cl["cues"]:
                have = {int(k): v for k, v in c["values"].items()}
                if not have:
                    continue
                for fid in kind:
                    if fid in have:
                        continue
                    donor = next((v for k, v in have.items() if kind.get(k) == kind[fid]), next(iter(have.values())))
                    c["values"][str(fid)] = dict(donor)
                    n += 1
        self._changed()
        return n

    def cue_set(self, lid, cue, fields):
        with self.lock:
            c = next((c for c in self._list(lid)["cues"] if c["id"] == cue), None)
            if not c:
                raise ValueError("No such cue")
            if "name" in fields and str(fields["name"]).strip():
                c["name"] = str(fields["name"]).strip()[:40]
            for k, hi in (("fade", 60), ("delay", 60), ("follow", 600)):
                if k in fields:
                    c[k] = None if fields[k] in (None, "") and k != "delay" else _num(fields[k], 0, hi, 0)
            if "fx" in fields:
                c["fx"] = [x for x in (clean_fx(f, {f["id"] for f in self.cfg["fixtures"]}) for f in fields["fx"] or []) if x]
        self._changed()

    def cue_delete(self, lid, cue):
        with self.lock:
            cl = self._list(lid)
            i = next((k for k, c in enumerate(cl["cues"]) if c["id"] == cue), None)
            if i is None:
                return
            cl["cues"].pop(i)
            pb = self.pb[cl["id"]]
            if pb.index is not None and pb.index >= i:
                pb.index = None if pb.index == i else pb.index - 1
                if pb.index is None:
                    pb.release(self.cfg["fade"])
        self._changed()

    def cue_move(self, lid, cue, to):
        with self.lock:
            cl = self._list(lid)
            i = next((k for k, c in enumerate(cl["cues"]) if c["id"] == cue), None)
            if i is None:
                return
            pb = self.pb[cl["id"]]
            current = cl["cues"][pb.index] if pb.index is not None else None
            c = cl["cues"].pop(i)
            cl["cues"].insert(int(_num(to, 0, len(cl["cues"]), 0)), c)
            if current is not None:
                pb.index = cl["cues"].index(current)
        self._changed()

    def list_new(self, name):
        with self.lock:
            cl = {"id": _id("l"), "name": (name or "").strip()[:32] or f"List {len(self.cfg['cuelists']) + 1}", "cues": [],
                  "chase": {"on": False, "beats": 1}, "loop": True, "fader": 1.0}
            self.cfg["cuelists"].append(cl)
            self.pb[cl["id"]] = Playback()
        self._changed()

    def list_set(self, lid, fields):
        with self.lock:
            cl = self._list(lid)
            if str(fields.get("name") or "").strip():
                cl["name"] = str(fields["name"]).strip()[:32]
            if "loop" in fields:
                cl["loop"] = bool(fields["loop"])
            if "chase" in fields:
                ch = fields["chase"] or {}
                cl["chase"] = {"on": bool(ch.get("on", cl["chase"]["on"])), "beats": int(_num(ch.get("beats", cl["chase"]["beats"]), 1, 64, 1))}
                self.pb[cl["id"]].chase_step = None
            slider = "fader" in fields
            if slider:
                cl["fader"] = _num(fields["fader"], 0, 1, 1)
        self._changed(slider=slider)

    def list_delete(self, lid):
        with self.lock:
            if len(self.cfg["cuelists"]) <= 1:
                raise ValueError("The show needs at least one cue list")
            cl = self._list(lid)
            if cl is self.cfg["cuelists"][0]:
                raise ValueError("The first list is the one the song follows: rename it instead")
            self.cfg["cuelists"].remove(cl)
            self.pb.pop(cl["id"], None)
        self._changed()

    def patch_add(self, profile, count=1, universe=1, address=None, name=None, group=None):
        with self.lock:
            profiles = self.profiles()
            p = profiles.get(profile)
            if not p:
                raise ValueError("Unknown fixture type")
            size, fixtures = footprint(p), self.cfg["fixtures"]
            count, universe = int(_num(count, 1, 128, 1)), int(_num(universe, 1, UNIVERSES, 1))
            fid = max([f["id"] for f in fixtures], default=0) + 1
            row = 0.15 + 0.7 * ((len({f["y"] for f in fixtures})) % 4) / 3
            base = (name or "").strip() or p["name"].split(" (")[0]
            a = int(address) if address else None
            first = 1 + sum(1 for f in fixtures if f["name"].startswith(base + " "))   # Beam 5, 6... after Beam 1-4
            added, full = [], None
            for k in range(count):
                at = a + k * size if a else next_address(fixtures, profiles, universe, size)
                if at is not None and at + size - 1 > 512:
                    at = None                              # a fixture never straddles two universes
                if at is None:
                    a = None
                    while at is None and universe < UNIVERSES:      # full: carry on in the next universe
                        universe += 1
                        at = next_address(fixtures, profiles, universe, size)
                    if at is None:
                        full = f"Every universe is full: patched {k} of {count}"
                        break
                    full = f"Universe {universe - 1} was full: the rest start in universe {universe}"
                f = clean_fixture({"name": f"{base} {first + k}", "profile": p["id"], "universe": universe, "address": at,
                                   "x": (k + 0.5) / count, "y": row}, profiles, fid)
                fixtures.append(f)
                added.append(fid)
                fid += 1
            if added:                                   # more of a kind join its group (a new kind gets one)
                gname = (str(group).strip()[:32] if group else "") or base    # a lighting position ("Front light"), else the type
                g = next((g for g in self.cfg["groups"] if g["name"] == gname), None)
                if g:
                    g["fixtures"] += added
                else:
                    self.cfg["groups"].append({"id": _id("g"), "name": gname, "fixtures": added})
        if full:
            self.show.say(full, "warn")
        self._changed()

    def fixture_set(self, fid, fields):
        with self.lock:
            i = next((k for k, f in enumerate(self.cfg["fixtures"]) if f["id"] == fid), None)
            if i is None:
                raise ValueError("No such fixture")
            self.cfg["fixtures"][i] = clean_fixture({**self.cfg["fixtures"][i], **fields}, self.profiles(), fid)
        self._changed(slider="x" in fields or "y" in fields)

    def stage_set(self, stage):
        """The whole stage, as the designer sends it (cleaned first)."""
        with self.lock:
            self.cfg["stage"] = clean_stage(stage)
        self._changed()

    def fixtures_delete(self, ids):
        with self.lock:
            gone = set(ids)
            self.cfg["fixtures"] = [f for f in self.cfg["fixtures"] if f["id"] not in gone]
            for g in self.cfg["groups"]:
                g["fixtures"] = [i for i in g["fixtures"] if i not in gone]
            self.cfg["groups"] = [g for g in self.cfg["groups"] if g["fixtures"]]     # a group of nothing is gone too
            for cl in self.cfg["cuelists"]:
                for c in cl["cues"]:
                    c["values"] = {k: v for k, v in c["values"].items() if int(k) not in gone}
                    for f in c["fx"]:
                        f["fixtures"] = [i for i in f["fixtures"] if i not in gone]
            for tr in self.cfg["sequencer"]["tracks"]:
                tr["fixtures"] = [i for i in tr["fixtures"] if i not in gone]
            for fid in gone:
                self.programmer.pop(fid, None)
        self._changed()

    def group_save(self, gid, name, fixtures):
        with self.lock:
            ids = {f["id"] for f in self.cfg["fixtures"]}
            g = next((g for g in self.cfg["groups"] if g["id"] == gid), None)
            if not g:
                g = {"id": _id("g")}
                self.cfg["groups"].append(g)
            g["name"] = (name or "").strip()[:32] or "Group"
            g["fixtures"] = [i for i in fixtures if i in ids]
        self._changed()

    def group_delete(self, gid):
        with self.lock:
            self.cfg["groups"] = [g for g in self.cfg["groups"] if g["id"] != gid]
        self._changed()

    def profile_save(self, profile):
        with self.lock:
            mine = self.cfg["profiles"]
            p = clean_profile(profile, {x["id"] for x in mine if x["id"] != profile.get("id")})
            if not p:
                raise ValueError("A fixture type needs a name and at least one channel")
            i = next((k for k, x in enumerate(mine) if x["id"] == p["id"]), None)
            if i is None:
                mine.append(p)
            else:
                mine[i] = p
                profiles = self.profiles()           # fixtures of this type may now need fewer / more channels
                self.cfg["fixtures"] = [clean_fixture(f, profiles, f["id"]) for f in self.cfg["fixtures"]]
        self._changed()

    def profile_delete(self, pid):
        with self.lock:
            if any(f["profile"] == pid for f in self.cfg["fixtures"]):
                raise ValueError("Fixtures still use this type: delete or change them first")
            self.cfg["profiles"] = [p for p in self.cfg["profiles"] if p["id"] != pid]
        self._changed()

    # ---- beat, sequencer, outputs ----------------------------------------------------------------
    def set_tempo(self, source=None, bpm=None):
        with self.lock:
            if source in ("tap", "manual"):
                self.cfg["tempo"]["source"] = source
            if bpm is not None:
                self.cfg["tempo"]["bpm"] = round(_num(bpm, 40, 240, 120), 1)
        self._changed()

    def tap(self):
        with self.lock:
            self.clock.tap()
        self._changed(slider=True)

    def seq_set(self, fields):
        with self.lock:
            s = self.cfg["sequencer"]
            if "on" in fields:
                s["on"] = bool(fields["on"])
            if fields.get("steps") in (8, 16, 32):
                s["steps"] = fields["steps"]
                for tr in s["tracks"]:
                    tr["steps"] = (tr["steps"] + [0] * 32)[:s["steps"]]
            if fields.get("per_beat") in (1, 2, 4):
                s["per_beat"] = fields["per_beat"]
        self._changed()

    def track_save(self, index, track):
        with self.lock:
            s, ids = self.cfg["sequencer"], {f["id"] for f in self.cfg["fixtures"]}
            old = s["tracks"][index] if index is not None and 0 <= index < len(s["tracks"]) else {}
            tr = {"name": str(track.get("name") or old.get("name") or f"Track {len(s['tracks']) + 1}")[:24],
                  "fixtures": [i for i in track.get("fixtures", old.get("fixtures", [])) if i in ids],
                  "action": track.get("action") if track.get("action") in ("flash", "hold") else old.get("action", "flash"),
                  "color": track.get("color", old.get("color", "")) or "",
                  "level": _num(track.get("level", old.get("level", 1.0)), 0, 1, 1.0),
                  "steps": ([1 if x else 0 for x in track.get("steps", old.get("steps", []))] + [0] * 32)[:s["steps"]]}
            if old:
                s["tracks"][index] = tr
            else:
                s["tracks"].append(tr)
        self._changed()

    def track_delete(self, index):
        with self.lock:
            tracks = self.cfg["sequencer"]["tracks"]
            if 0 <= index < len(tracks):
                tracks.pop(index)
        self._changed()

    def step(self, track, step, on):
        with self.lock:
            tracks = self.cfg["sequencer"]["tracks"]
            if 0 <= track < len(tracks) and 0 <= step < len(tracks[track]["steps"]):
                tracks[track]["steps"][step] = 1 if on else 0
        self._changed()

    def output_set(self, universe, output):
        with self.lock:
            u = int(_num(universe, 1, UNIVERSES, 1))
            self.cfg["outputs"][str(u)] = clean_output({**self.cfg["outputs"].get(str(u), {}), **(output or {})}, u)
        self._changed()

    def output_delete(self, universe):
        with self.lock:
            self.cfg["outputs"].pop(str(universe), None)
            self.outputs.status.pop(int(universe), None)
        self._changed()

    def find_nodes(self):
        """Scan for hardware: Art-Net nodes, then the RDM lights behind them, and USB interfaces (blocks ~4 s)."""
        self.scanning = True
        self.show.changed()
        rdm = []
        try:
            nodes = discover()
            self.error = "" if nodes else "No Art-Net nodes answered. Check the cable, the node's IP and that it is on the same network."
            if nodes:
                rdm = rdm_discover(nodes)
        except OSError as e:
            nodes, self.error = [], f"Could not listen for Art-Net replies ({e.strerror or e}). Is another lighting app using port 6454?"
        finally:
            self.scanning = False
        self.nodes, self.rdm = nodes, rdm
        self.ports = ports()
        self.show.changed()

    def adopt(self, uids):
        """Patch lights found over RDM at the address they already listen on, and route their universe to their node."""
        found = {d["uid"]: d for d in match_found(self.rdm, self.cfg["fixtures"], self.profiles())}
        for uid in uids:
            d = found.get(uid)
            if not d or d["state"] == "ok" or not d["profile"] or not d["address"]:
                continue
            self.patch_add(d["profile"], 1, d["universe"], d["address"], d["label"] or d["model"] or None)
            with self.lock:
                self.cfg["fixtures"][-1]["rdm"] = uid
        self.connect()

    def connect(self):
        """Send every universe the patch uses to the Art-Net node that outputs it (universes already routed stay)."""
        used = {f["universe"] for f in self.cfg["fixtures"]}
        for n in self.nodes:
            for pa in n.get("ports") or []:
                u = pa + 1
                if u in used and self.cfg["outputs"].get(str(u), {}).get("protocol", "off") == "off":
                    self.output_set(u, {"protocol": "artnet", "host": n["ip"], "address": pa})

    def set_monitor(self, universe):
        self.monitor = int(universe) if universe else None

    # ---- song timelines ------------------------------------------------------------------------------
    def _lane_fixtures(self, tl):
        groups = {g["id"]: g["fixtures"] for g in self.cfg["groups"]}
        everyone = [f["id"] for f in self.cfg["fixtures"]]
        ids = set(everyone)
        return {lane["id"]: [i for i in lane["fixtures"] if i in ids] if "fixtures" in lane else groups.get(lane["group"], everyone if lane["group"] is None else [])
                for lane in tl["lanes"]}

    def aims(self):
        """Each moving head's pan and tilt for the named places on stage (kept until the rig or stage changes)."""
        if self._aims is None:
            self._aims = head_aims(self.cfg["fixtures"], self.profiles(), self.cfg["stage"])
        return self._aims

    def _tl(self, song):
        tl = self.cfg["timelines"].get(song)
        if not tl:
            raise ValueError("This song has no lighting timeline yet: analyse it first")
        return tl

    def audio_path(self, song):
        """The audio a song's timeline is analysed from: a file chosen for it (or a recording made by older versions)."""
        tl = self.cfg["timelines"].get(song) or {}
        if tl.get("audio") and Path(tl["audio"]).is_file():
            return tl["audio"]
        ref = songlib.REF_DIR / f"{song}.wav"
        return str(ref) if ref.is_file() else None

    def tl_open_song(self, song):
        self.tl_open = song
        self.show.changed()

    def tl_audio(self, song, path):
        if not Path(path).is_file():
            raise ValueError("That audio file was not found")
        with self.lock:
            tl = self.cfg["timelines"].setdefault(song, {"audio": None, "analysis": {}, "vibe": "", "parsed": None, "lanes": []})
            tl["audio"] = str(path)
            self.tl_open = song
        self._changed()

    def tl_analyse(self, song):
        """Analyse a song's audio (a few seconds of work; run it off the event loop)."""
        path = self.audio_path(song)
        if not path:
            raise ValueError("Choose the song's audio first")
        self.analysing.add(song)
        self.show.changed()
        try:
            import librosa
            y, sr = librosa.load(path, sr=22050, mono=True)
            a = analyse(y, sr)
            a["stems"] = stems(y, sr)
            a["eq"] = eq_bands(y, sr)
            s = self.show.songs.get(song)
            if s and s.get("cues"):                    # taught: the band's own section names
                import numpy as np
                grid = np.arange(0, a["duration"], 0.25)
                secs = sections_from_cues(s["cues"], songlib.flat(s), a["duration"], np.array(a["energy"]), grid[:len(a["energy"])])
                a["sections"] = secs or a["sections"]
        finally:
            self.analysing.discard(song)
        with self.lock:
            tl = self.cfg["timelines"].setdefault(song, {"audio": None, "analysis": {}, "vibe": "", "parsed": None, "lanes": []})
            tl["analysis"] = a
            if not tl["lanes"]:
                tl["lanes"] = lanes_for(self.cfg["fixtures"], self.profiles(), self.cfg["stage"])
            self.tl_open = song
        title = self.show.songs.get(song, {}).get("title", song)
        self.show.say(f"Lights: analysed “{title}”: {round(a['bpm'])} BPM, {len(a['sections'])} sections", "light")
        self._changed()

    def tl_generate(self, song, vibe):
        with self.lock:
            tl = self._tl(song)
            if not tl["analysis"].get("sections"):
                raise ValueError("Analyse the song first")
            parsed = parse_vibe(vibe)
            # one lane per role, from the rig as it is now (lights added since join theirs); a lane keeps its
            # id and automation across re-generates, and lanes made by hand are kept
            fresh = lanes_for(self.cfg["fixtures"], self.profiles(), self.cfg["stage"])
            old = {ln["role"]: ln for ln in tl["lanes"] if ln.get("generated")}
            for ln in fresh:
                if ln["role"] in old:
                    ln["id"], ln["auto"] = old[ln["role"]]["id"], old[ln["role"]].get("auto", {})
            tl["lanes"] = fresh + [ln for ln in tl["lanes"] if ln.get("own")]
            generate(tl["analysis"], tl["lanes"], parsed)
            parsed["plan"] = [[ln["name"], len(ln["fixtures"]), ROLES[ln["role"]][1]] for ln in fresh]
            parsed["advice"] = advice(fresh, parsed, self.cfg["stage"])
            tl["vibe"], tl["parsed"] = str(vibe or "")[:400], parsed
        self._changed()

    def tl_clip(self, song, lane, clip):
        with self.lock:
            tl = self._tl(song)
            ln = next((x for x in tl["lanes"] if x["id"] == lane), None)
            if not ln:
                raise ValueError("No such lane")
            c = clean_clip(clip, tl["analysis"].get("duration") or 600)
            i = next((k for k, x in enumerate(ln["clips"]) if x["id"] == c["id"]), None)
            if i is None:
                ln["clips"].append(c)
            else:
                ln["clips"][i] = c
            ln["clips"].sort(key=lambda x: x["start"])
        self._changed(slider=True)

    def tl_clip_delete(self, song, lane, clip):
        with self.lock:
            for ln in self._tl(song)["lanes"]:
                if ln["id"] == lane:
                    ln["clips"] = [c for c in ln["clips"] if c["id"] != clip]
        self._changed()

    def tl_lane(self, song, lane, fields):
        with self.lock:
            tl = self._tl(song)
            ln = next((x for x in tl["lanes"] if x["id"] == lane), None)
            if ln is None:
                ln = {"id": _id("n"), "name": "Lane", "group": None, "role": "wash", "clips": [], "own": True}
                tl["lanes"].append(ln)
            if str(fields.get("name") or "").strip():
                ln["name"] = str(fields["name"]).strip()[:24]
            if "group" in fields:
                ln["group"] = fields["group"] if any(g["id"] == fields["group"] for g in self.cfg["groups"]) else None
                ln.pop("fixtures", None)
                ln["own"], ln["generated"] = True, False        # chosen by hand: Generate leaves it be
            if fields.get("role") in ROLES:
                ln["role"] = fields["role"]
        self._changed()

    def tl_auto(self, song, lane, param, points):
        """Set one automation curve of a lane (an empty list removes it)."""
        if param not in AUTO:
            raise ValueError("Unknown automation")
        with self.lock:
            tl = self._tl(song)
            ln = next((x for x in tl["lanes"] if x["id"] == lane), None)
            if ln is None:
                raise ValueError("No such lane")
            pts = clean_auto(points, tl["analysis"].get("duration"))
            auto = ln.setdefault("auto", {})
            if pts:
                auto[param] = pts
            else:
                auto.pop(param, None)
        self._changed()

    def tl_lane_delete(self, song, lane):
        with self.lock:
            tl = self._tl(song)
            tl["lanes"] = [x for x in tl["lanes"] if x["id"] != lane]
        self._changed()

    def tl_play(self, song, at=0.0, playing=True):
        with self.lock:
            self.player.set(song, max(0.0, float(at)), playing)
        self.show.changed()

    def tl_delete(self, song):
        with self.lock:
            self.cfg["timelines"].pop(song, None)
            if self.player.song == song:
                self.player.stop()
        self._changed()


    # ---- live controls ----------------------------------------------------------------------------
    def set(self, key, value):
        """Show-wide settings and live controls (also what the iPad remote and older apps send)."""
        if key == "flash":
            return self._flash(1.0)
        if key == "blackout":
            self.blackout = bool(value)
            return self.show.changed()
        with self.lock:                          # never tell the show while holding the lock (it reads us)
            c = self.cfg
            slider = key in ("master", "reactive", "fade", "offset")
            if key in ("master", "reactive"):
                c[key] = _num(value, 0, 1, c[key])
            elif key == "fade":
                c[key] = _num(value, 0, 20, c[key])
            elif key == "offset":                    # ms the lights run ahead of the song (DMX and fixtures lag)
                c[key] = round(_num(value, -500, 500, c.get(key, 0)))
            elif key == "quantize" and value in QUANTIZE:
                c[key] = value
            elif key == "follow":
                c[key] = bool(value)
            elif key == "listen":
                c["listen"] = bool(value)
                if not c["listen"]:
                    self.react.level = {k: 0.0 for k in self.react.level}
                    self.react.eq = [0.0] * len(self.react.eq)
                    self.react.heard = 0.0
            elif key == "map" and value.get("kind") in KINDS:
                c["map"][value["kind"]] = value.get("look") or ""
            elif key == "react" and value.get("part") in PARTS:
                c["react"][value["part"]].update({k: v for k, v in value.items() if k != "part"})
                c["react"] = clean_rules(c["react"], {g["id"] for g in c["groups"]})
            elif key == "eq" and isinstance(value, dict):
                c["eq"] = clean_eq({**c["eq"], **value}, {g["id"] for g in c["groups"]})
            elif key == "song_map" and value.get("kind") in KINDS and value.get("song"):
                m = c["song_map"].setdefault(str(value["song"]), {})
                if value.get("look"):
                    m[value["kind"]] = value["look"]
                else:
                    m.pop(value["kind"], None)
                    if not m:
                        c["song_map"].pop(str(value["song"]))
            else:
                return None
        self._changed(slider=slider)

    def _flash(self, strength=1.0):
        now = time.monotonic()
        if now - self.last_flash >= FLASH_GAP:
            self.last_flash = now
            self.hit = max(self.hit, strength)

    def hear(self, block, now=None):
        """A block of the band's audio: find what each part is doing and let the lights react."""
        now = time.monotonic() if now is None else now
        hits, levels = self.ears.feed(block)
        with self.lock:
            if not self.cfg.get("listen", True) or self.player.playing:
                return                                 # mic kill switch on, or the timeline's own stems drive it (no echo from speakers)
            self.react.level.update(levels)
            self.react.eq = list(self.ears.eq)
            self.react.heard = now
            for part in hits:
                rule = self.cfg["react"].get(part)
                if rule and rule["on"]:
                    self.react.hit(part, rule, now)

    def _timeline_stems(self, now):
        """While a timeline plays in the app, its analysed stems drive the reactions."""
        p = self.player
        tl = self.cfg["timelines"].get(p.song) if p.playing else None
        st = tl and tl["analysis"].get("stems")
        if not st:
            self._tl_last = None
            return
        t = p.position(now)
        prev, self._tl_last = self._tl_last, t
        k = int(t / STEM_STEP)
        eq = tl["analysis"].get("eq")
        if eq:
            self.react.eq = [v / 99 for v in eq[min(k, len(eq) - 1)]]
        for part, d in st.items():
            if part in self.react.level and d["level"]:
                self.react.level[part] = d["level"][min(k, len(d["level"]) - 1)]
            if prev is not None and 0 <= t - prev < 0.5 and self.cfg["react"][part]["on"]:
                for h in d["hits"]:
                    if prev < h <= t:
                        self.react.hit(part, self.cfg["react"][part], now)
        self.react.heard = now

    # ---- the engine -----------------------------------------------------------------------------
    # ---- Session view (like Ableton Live's): launch a look on a group, on the next bar or beat ----
    def launch(self, group=None, cue=None):
        """Launch `cue` (a look in the first cue list) on `group`, or on every group (a scene).
        cue None stops the group (or all of them: back to the arrangement)."""
        with self.lock:
            groups = [g["id"] for g in self.cfg["groups"]]
            if group is not None and group not in groups:
                raise ValueError("No such group")
            if cue is not None and not any(c["id"] == cue for c in self.cfg["cuelists"][0]["cues"]):
                raise ValueError("No such look")
            step = QUANTIZE[self.cfg["quantize"]]
            b = self.clock.beats
            at = b if not step else math.ceil(b / step - 0.03) * step      # a hair late still lands on this one
            for gid in ([group] if group is not None else groups):
                self.queued = [q for q in self.queued if q[1] != gid] + [(at, gid, cue)]
        self.show.changed()

    def _session(self, base, beats, dt, now):
        if self.queued:
            for _, gid, cue in [q for q in self.queued if q[0] <= beats]:
                if cue is None:
                    self.session.pop(gid, None)
                else:
                    self.session[gid] = cue
            self.queued = [q for q in self.queued if q[0] > beats]
        if not self.session:
            return
        cues = {c["id"]: c for c in self.cfg["cuelists"][0]["cues"]}
        for g in self.cfg["groups"]:
            cue = cues.get(self.session.get(g["id"]))
            if not cue:
                continue
            mine = set(g["fixtures"])
            vals = {}
            for fid in mine:
                if fid in base:
                    vals[fid] = {**base[fid], "dim": 0.0, **(cue["values"].get(str(fid)) or {})}
            for k, f in enumerate(cue["fx"]):
                ids = [i for i in f["fixtures"] if i in mine]
                if ids:
                    self.fxr.apply({**f, "fixtures": ids}, vals, beats, dt, now, ("ses", g["id"], k))
            for fid, v in vals.items():
                base[fid].update(v)

    def _compose(self, dt, now, live=True):
        """Merge every layer into {fixture id: attributes}. live=False: the static look (for Record)."""
        profiles = self.profiles()
        base = {f["id"]: defaults(profiles[f["profile"]]) for f in self.cfg["fixtures"]}
        stamp = {}
        beats = self.clock.beats
        for cl in self.cfg["cuelists"]:
            pb = self.pb.get(cl["id"])
            if pb is None:
                continue
            if live and pb.update(dt, cl, beats) == "next":
                self._pending.append(cl["id"])
            if not pb.active:
                continue
            out = pb.output()
            if live and pb.index is not None and pb.index < len(cl["cues"]):
                for k, f in enumerate(cl["cues"][pb.index]["fx"]):
                    for fid in f["fixtures"]:
                        if fid in base and fid not in out:
                            out[fid] = {"dim": 0.0}
                        out.get(fid, {}).setdefault("dim", 0.0)
                        for a in ("r", "g", "b", "pan", "tilt"):
                            if fid in out and a not in out[fid]:
                                out[fid][a] = base[fid].get(a, 0.5)
                    self.fxr.apply(f, out, beats, dt, now, (cl["id"], k))
            fader = cl["fader"]
            for fid, v in out.items():
                b = base.get(fid)
                if b is None:
                    continue
                for a, x in v.items():
                    if a == "dim":
                        b["dim"] = max(b["dim"], x * fader)
                    elif pb.stamp >= stamp.get((fid, a), -1.0):
                        b[a], stamp[(fid, a)] = x, pb.stamp
        if live and self.player.playing and self.player.song in self.cfg["timelines"]:
            tl = self.cfg["timelines"][self.player.song]
            for fid, v in render_timeline(tl, self._lane_fixtures(tl), self.lit_at(now), now, self.player, self.fxr, dt, self.aims()).items():
                if fid in base:
                    base[fid].update(v)
        if live:
            self._session(base, beats, dt, now)
            self.seq.apply(self.cfg["sequencer"], base, beats, now)
        if live and (self.player.playing or self.cfg.get("listen", True)):
            groups = {g["id"]: g["fixtures"] for g in self.cfg["groups"]}
            self.react.apply(self.cfg["react"], self.cfg["reactive"], base, groups, list(base), dt, now)
            eq = self.cfg["eq"]
            xs = {f["id"]: f.get("x", 0.5) for f in self.cfg["fixtures"]}
            self.react.apply_eq(eq, self.cfg["reactive"], base, sorted(groups.get(eq["group"], list(base)) if eq["group"] else list(base), key=lambda i: xs.get(i, 0.5)))
        for fid, v in self.programmer.items():
            if fid in base:
                base[fid].update(v)
        if live:
            for k, f in enumerate(self.prog_fx):
                self.fxr.apply(f, base, beats, dt, now, ("prog", k))
        return base

    def tick(self, dt, now=None):
        """One frame: advance time, merge the layers, apply the music and the masters."""
        now = time.monotonic() if now is None else now
        with self.lock:
            self._pending = []
            p = self.player
            tl = self.cfg["timelines"].get(p.song) if p.playing else None
            if tl and tl["analysis"].get("duration") and p.position(now) > tl["analysis"]["duration"]:
                p.stop()
            if tl and tl["analysis"].get("beats"):
                self.clock.beats = beat_at(self.lit_at(now), tl["analysis"]["beats"])    # every effect on the song's beat
            else:
                self.clock.tick(dt)
            self._timeline_stems(now)
            vals = self._compose(dt, now)
            self.hit *= math.exp(-dt / 0.15)
            for v in vals.values():
                d = max(v["dim"], self.hit)
                v["dim"] = 0.0 if self.blackout else min(1.0, d * self.cfg["master"])
            self.values = vals
            pending = self._pending
        for lid in pending:                      # follow / chase steps (outside the lock: they tell the show)
            cl = self._list(lid)
            self.go(lid, fade=min(self.cfg["fade"], 60 / self.clock.bpm() * cl["chase"]["beats"] / 2) if cl["chase"]["on"] else None)
        return vals

    def lit_at(self, now=None):
        """Where the lighting is in the song: the song's time plus the sync offset."""
        return self.player.position(now) + self.cfg.get("offset", 0) / 1000.0

    def bpm(self):
        """The tempo everything runs at: the song's own while its timeline plays, else the clock's."""
        tl = self.cfg["timelines"].get(self.player.song) if self.player.playing else None
        return float(tl["analysis"]["bpm"]) if tl and tl["analysis"].get("bpm") else self.clock.bpm()

    def universes(self):
        """{universe: 512 bytes} for every universe that has fixtures or an output."""
        with self.lock:
            profiles = self.profiles()
            bufs = {int(u): bytearray(512) for u in self.cfg["outputs"]}
            for f in self.cfg["fixtures"]:
                v = self.values.get(f["id"])
                p = profiles[f["profile"]]
                data = encode(f, p, v if v is not None else defaults(p))
                a = f["address"] - 1
                bufs.setdefault(f["universe"], bytearray(512))[a:a + len(data)] = data
            return {u: bytes(b) for u, b in bufs.items()}

    def dmx(self, universe=1):
        return self.universes().get(universe, bytes(512))

    def send(self):
        for u, data in self.universes().items():
            o = self.cfg["outputs"].get(str(u))
            if o:
                self.outputs.send(u, data, o)

    def _rgb8(self):
        """What each fixture shows (the 3D view, the rig dots): every colour source it has, not only RGB."""
        profiles = self.profiles()
        return [shown(profiles[f["profile"]], self.values.get(f["id"]) or {}) for f in self.cfg["fixtures"]]

    def live(self):
        """The fast message for the app: colours, aim, beat, playbacks (10 a second)."""
        with self.lock:
            msg = {"type": "lights", "rgb": self._rgb8(),
                   "pos": [[round(self.values.get(f["id"], {}).get(k, 0.5), 3) for k in ("pan", "tilt", "zoom")] for f in self.cfg["fixtures"]],
                   "beat": round(self.clock.beats, 3), "bpm": round(self.bpm(), 1), "step": self.seq.step,
                   "lists": {cl["id"]: [self.pb[cl["id"]].index, round(self.pb[cl["id"]].progress(), 3)] for cl in self.cfg["cuelists"]},
                   "tl": [self.player.song, round(self.player.position(), 3), self.player.playing],
                   "stems": {p: [round(self.react.level[p], 2), round(self.react.env[p], 2)] for p in PARTS},
                   "eq": [round(v, 2) for v in self.react.eq],
                   "session": self.session, "queued": [[round(a, 2), g, c] for a, g, c in self.queued]}
        if self.monitor:
            msg["dmx"] = list(self.dmx(self.monitor))
        return msg

    def checks(self, setlist=()):
        """Everything that would go wrong at the show, worst first: [level "bad" | "warn" | "tip", text, where to fix it].
        Call with the lock held."""
        c, profiles, out = self.cfg, self.profiles(), []
        fx = c["fixtures"]
        if not fx:
            return [["bad", "No lights patched yet.", "rig"]]
        if (n := len(clashes(fx, profiles))):
            out.append(["bad", f"{n} lights share DMX channels: they will fight each other.", "console"])
        for u in sorted({f["universe"] for f in fx}):
            o = c["outputs"].get(str(u), {})
            err = self.outputs.status.get(u)
            if o.get("protocol", "off") == "off":
                out.append(["warn", f"Universe {u} has lights but sends nowhere: they only show on screen.", "rig"])
            elif err:
                out.append(["bad", f"Universe {u} can't send: {err}", "rig"])
        unplaced = sum(1 for f in fx if not f.get("pos") and profiles[f["profile"]]["kind"] == "mover")
        if unplaced:
            out.append(["warn", f"{unplaced} moving heads aren't placed on the stage, so their aim is a guess.", "stage"])
        rl = roles(fx, profiles, c["stage"])
        if "front" not in rl.values():
            out.append(["warn", "No front light: the band's faces will be dark.", "vibe"])
        ids = set(rl)
        for sid in setlist:
            tl = c["timelines"].get(sid)
            title = self.show.songs.get(sid, {}).get("title", sid)
            if not tl or not any(ln["clips"] for ln in tl["lanes"]):
                out.append(["tip", f"“{title}” has no lighting of its own: it follows the section cues.", "songs"])
                continue
            lit = {i for ln in tl["lanes"] if "fixtures" in ln for i in ln["fixtures"]}
            if any(ln.get("generated") for ln in tl["lanes"]) and lit != ids:
                out.append(["warn", f"The rig changed since “{title}” was written: generate it again.", "vibe"])
        if c["master"] < 0.5:
            out.append(["warn", f"Master is at {round(c['master'] * 100)}%.", "show"])
        if self.blackout:
            out.append(["warn", "Blackout is on.", "show"])
        return sorted(out, key=lambda x: ("bad", "warn", "tip").index(x[0]))

    def state(self):
        setlist = list(self.show.setlist)              # read before our lock: the show has its own
        with self.lock:
            c = self.cfg
            main = c["cuelists"][0]
            mi = self.pb[main["id"]].index
            looks = [{"name": cue["name"], "colors": self._colors(cue), "level": max([v.get("dim", 0) for v in cue["values"].values()] or [0]),
                      "fx": (cue["fx"][0]["type"] if cue["fx"] else "static")} for cue in main["cues"]]
            tls = c["timelines"]
            return {**{k: v for k, v in c.items() if k != "timelines"},
                    "timeline": ({"song": self.tl_open, **tls[self.tl_open]} if self.tl_open in tls else None),
                    "tl_songs": {sid: {"analysed": bool(t["analysis"].get("sections")), "clips": sum(len(x["clips"]) for x in t["lanes"]),
                                       "audio": bool(self.audio_path(sid))} for sid, t in tls.items()},
                    "tl_open": self.tl_open, "analysing": sorted(self.analysing),
                    "tl_play": {"song": self.player.song, "at": round(self.player.position(), 3), "playing": self.player.playing},
                    "parts": list(PARTS), "react_actions": list(REACT_ACTIONS),
                    "builtin": BUILTIN, "attrs": ATTRS, "auto_params": AUTO, "fx_types": FX_LABEL, "fx_moves": FX, "kinds": list(KINDS),
                    "programmer": {str(k): v for k, v in self.programmer.items()}, "prog_fx": self.prog_fx,
                    "playing": {cl["id"]: {"index": self.pb[cl["id"]].index, "active": self.pb[cl["id"]].active} for cl in c["cuelists"]},
                    "blackout": self.blackout, "bpm": round(self.bpm(), 1), "error": self.error,
                    "status": {str(k): v for k, v in self.outputs.status.items()}, "nodes": self.nodes, "ports": self.ports,
                    "found": match_found(self.rdm, c["fixtures"], self.profiles()), "scanning": self.scanning,
                    "checks": self.checks(setlist),
                    "clashes": clashes(c["fixtures"], self.profiles()),
                    # what the iPad remote and older windows read
                    "look": main["cues"][mi]["name"] if mi is not None and mi < len(main["cues"]) else "", "looks": looks,
                    "rgb": self._rgb8()}

    @staticmethod
    def _colors(cue):
        seen = []
        for v in cue["values"].values():
            h = "#%02x%02x%02x" % tuple(int(min(1, max(0, v.get(k, 1))) * 255) for k in ("r", "g", "b"))
            if v.get("dim", 0) <= 0:
                h = "#000000"
            if h not in seen:
                seen.append(h)
        return seen[:4] or ["#000000"]

    # ---- running --------------------------------------------------------------------------------
    def start(self):
        self._stop = threading.Event()              # a fresh one, so the console can be started again
        threading.Thread(target=self._run, args=(self._stop,), daemon=True).start()

    def stop(self):
        self._stop.set()
        self.outputs.close()
        if self._dirty:
            self._save()

    def _run(self, stop):
        last, n = time.monotonic(), 0
        while not stop.wait(1.0 / FPS):
            now = time.monotonic()
            self.tick(now - last, now)
            last = now
            self.send()
            if self._dirty and now - self._dirty > 1.0:
                with self.lock:
                    self._dirty = 0.0
                    self._save()
            n += 1
            if n % 4 == 0:                                # 10 times a second to the app
                self.publish(self.live())
