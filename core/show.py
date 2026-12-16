"""Show state: the single source of truth.

Everything that changes what is on screen goes through this class, whether
it came from an operator click, a keyboard shortcut, OSC, or the listening
engine. Two kinds of message go out to every window:

  library - songs, playlists, media (only when they change)
  state   - everything live: slides, layers, theme, timers, AI, inputs

What the audience sees is built from layers, back to front, like
ProPresenter:  background  ->  media  ->  slide text  ->  props (logo, timer)
->  messages,  with an overall fade to black on top.
"""
import json
import secrets
import threading
import time
import uuid
from collections import deque
from pathlib import Path

from . import songs as songlib

THEME_DEFAULT = {"bg": "aurora", "font": "system", "size": "m", "align": "center",
                 "color": "#ffffff", "shadow": True, "caps": False, "transition": "fade"}
THEME_VALUES = {"bg": None, "font": ("system", "serif", "rounded", "condensed", "mono"),
                "size": ("s", "m", "l", "xl"), "align": ("center", "lower", "top"),
                "color": None, "shadow": (True, False), "caps": (True, False), "transition": ("fade", "cut")}
PRESET_BGS = ("aurora", "sunset", "deep", "forest", "none")
STAGE_DEFAULT = {"next": True, "clock": True, "section": True, "ai": True, "timer": None}
AI_DEFAULT = {"music": True, "lyrics": True, "model": "base.en"}
OSC_DEFAULT = {"enabled": False, "port": 8000}
new_pin = lambda: f"{secrets.randbelow(10**6):06d}"


def settings_path():
    return songlib.base() / "settings.json"


class Show:
    def __init__(self, publish=lambda msg: None):
        self.lock = threading.RLock()
        self.publish = publish            # callable(dict); safe from any thread
        self.songs = songlib.load_all()
        self.playlists = songlib.load_playlists(self.songs)
        self.media = songlib.load_media()

        self.live = {"song": None, "slide": None}
        self.preview = None               # {"song", "slide", "by": next | operator | ai}
        self.slide_hidden = False         # "Clear slide" hides the text but keeps the position
        self.media_layer = None           # {"id", "loop"} playing over the background
        self.props = {"logo": False, "timer": None}
        self.black = False
        self.mode = "manual"              # manual | assist | auto
        self.audio = {"mode": "idle"}     # what the listener is doing
        self.log = deque(maxlen=60)
        self.rec_cues = None              # cues being captured while recording
        self.rec_clock = None             # () -> seconds into the recording
        self.devices = []
        self.input = {"source": "mic", "device": None}
        self.providers = {}               # name -> () -> dict, merged into every state message
        self.on_section = None            # called with the section name when Program changes
        self.on_operator = None           # called with (song, slide) when a person moves the slides
        self.journal = None               # open session log while listening (training data)

        s = songlib.read_json(settings_path(), {})
        self.theme = {**THEME_DEFAULT, **s.get("theme", s.get("look", {}))}
        self.message = {"on": False, "text": s.get("message", "")}
        self.stage_message = {"on": False, "text": s.get("stage_message", "")}
        self.stage = {**STAGE_DEFAULT, **s.get("stage", {})}
        self.ai = {**AI_DEFAULT, **s.get("ai", {})}
        self.osc = {**OSC_DEFAULT, **s.get("osc", {})}
        self.remote = {"enabled": False, "pin": new_pin(), **s.get("remote", {})}   # iPad / phone remote
        self.modules = {k: bool(v) for k, v in s.get("modules", {}).items()}       # optional features turned on/off
        self.files = [f for f in s.get("files", []) if Path(f).exists()]
        self.timers = s.get("timers") or [{"id": "t1", "name": "Countdown", "duration": 300,
                                           "running": False, "ends_at": None, "left": 300}]
        for t in self.timers:             # a restart never resumes a countdown silently
            if t["running"]:
                t.update(running=False, left=max(0, t["ends_at"] - time.time()), ends_at=None)

    # ---- persistence ----------------------------------------------------
    def _save_settings(self):
        songlib.write_json(settings_path(), {
            "theme": self.theme, "message": self.message["text"], "stage_message": self.stage_message["text"],
            "stage": self.stage, "ai": self.ai, "osc": self.osc, "remote": self.remote, "modules": self.modules, "files": self.files, "timers": self.timers})

    def _save_playlists(self):
        songlib.save_playlists(self.playlists)

    # ---- messages to the windows ------------------------------------------
    def _media(self, mid):
        return next((m for m in self.media if m["id"] == mid), None)

    def _slide(self, ref):
        out = {"text": "", "next": "", "title": "", "section": "", "index": None, "count": 0}
        song = self.songs.get(ref["song"]) if ref else None
        if song and ref["slide"] is not None:
            slides = songlib.flat(song)
            i = ref["slide"]
            if 0 <= i < len(slides):
                out.update(text=slides[i]["text"], section=slides[i]["section"], title=song["title"],
                           next=slides[i + 1]["text"] if i + 1 < len(slides) else "",
                           index=i, count=len(slides))
        return out

    def _bg(self):
        bg = self.theme["bg"]
        if bg.startswith("media:"):
            m = self._media(bg[6:])
            return {"type": "media", "id": m["id"], "kind": m["kind"]} if m else {"type": "preset", "name": "none"}
        return {"type": "preset", "name": bg if bg in PRESET_BGS else "aurora"}

    def _timer(self, tid):
        return next((dict(t) for t in self.timers if t["id"] == tid), None)

    def _output(self, preview=False):
        if preview:
            out = self._slide(self.preview)
            out.update(hidden=False, media=None, logo=False, timer=None, message="", black=False)
        else:
            out = self._slide(self.live)
            m = self._media(self.media_layer["id"]) if self.media_layer else None
            out.update(hidden=self.slide_hidden,
                       media={"id": m["id"], "kind": m["kind"], "loop": self.media_layer["loop"]} if m else None,
                       logo=self.props["logo"], timer=self._timer(self.props["timer"]),
                       message=self.message["text"] if self.message["on"] else "", black=self.black)
        out.update(theme=dict(self.theme), bg=self._bg())
        return out

    def library_snapshot(self):
        with self.lock:
            return {"type": "library", "songs": [songlib.public(s) for s in self.songs.values()],
                    "playlists": json.loads(json.dumps(self.playlists)), "media": list(self.media)}

    def snapshot(self):
        with self.lock:
            return {"type": "state", "now": time.time(),
                    "live": dict(self.live), "preview": dict(self.preview) if self.preview else None,
                    "slide_hidden": self.slide_hidden, "black": self.black,
                    "media_layer": dict(self.media_layer) if self.media_layer else None,
                    "props": dict(self.props), "mode": self.mode, "audio": dict(self.audio),
                    "theme": dict(self.theme), "message": dict(self.message),
                    "stage_message": dict(self.stage_message), "stage": dict(self.stage),
                    "timers": [dict(t) for t in self.timers], "ai": {**self.ai, "custom": songlib.custom_models()},
                    "osc": dict(self.osc), "remote": dict(self.remote),
                    "output": self._output(), "preview_output": self._output(preview=True),
                    "stage_timer": self._timer(self.stage["timer"]),
                    "devices": self.devices, "files": list(self.files), "input": dict(self.input),
                    "log": list(self.log),
                    **{name: fn() for name, fn in self.providers.items()}}

    def changed(self):
        self.publish(self.snapshot())
        self._save_session()

    # ---- crash recovery: what was on air comes back after a restart ------------------
    SESSION_MAX_AGE = 30 * 60

    def _session(self):
        with self.lock:
            return {"live": dict(self.live), "preview": dict(self.preview) if self.preview else None,
                    "slide_hidden": self.slide_hidden, "black": self.black, "mode": self.mode,
                    "media_layer": dict(self.media_layer) if self.media_layer else None,
                    "props": dict(self.props), "message_on": self.message["on"],
                    "stage_message_on": self.stage_message["on"],
                    "listening": self.audio.get("mode") == "listen", "input": dict(self.input)}

    def _save_session(self):
        s = self._session()
        if s != getattr(self, "_saved_session", None):
            self._saved_session = s
            try:
                songlib.write_json(songlib.base() / "session.json", {**s, "saved_at": time.time()})
            except OSError:
                pass

    def restore_session(self):
        """After a crash or restart: put back what was on air (if it was recent). Returns the saved session."""
        s = songlib.read_json(songlib.base() / "session.json", None)
        if not s or time.time() - s.get("saved_at", 0) > self.SESSION_MAX_AGE:
            return None
        with self.lock:
            live = s.get("live") or {}
            if live.get("song") in self.songs and live.get("slide") is not None and self._valid(live["song"], live["slide"]):
                self.live = live
            p = s.get("preview")
            if p and p.get("song") in self.songs and self._valid(p["song"], p["slide"]):
                self.preview = p
            self.slide_hidden, self.black = bool(s.get("slide_hidden")), bool(s.get("black"))
            if s.get("mode") in ("manual", "assist", "auto"):
                self.mode = s["mode"]
            ml = s.get("media_layer")
            self.media_layer = ml if ml and self._media(ml.get("id")) else None
            props = s.get("props") or {}
            self.props = {"logo": bool(props.get("logo")), "timer": props.get("timer") if self._timer(props.get("timer")) else None}
            self.message["on"] = bool(s.get("message_on")) and bool(self.message["text"])
            self.stage_message["on"] = bool(s.get("stage_message_on")) and bool(self.stage_message["text"])
        self.say("Restored the show after a restart", "warn")
        return s

    def library_changed(self):
        self.publish(self.library_snapshot())
        self.changed()

    def say(self, text, kind="info"):
        stamp = time.strftime("%H:%M:%S")
        with self.lock:
            self.log.appendleft({"t": stamp, "text": text, "kind": kind})
        try:
            logs = songlib.base() / "logs"
            logs.mkdir(parents=True, exist_ok=True)
            with open(logs / "activity.log", "a") as f:
                f.write(f"{time.strftime('%Y-%m-%d')} {stamp} [{kind}] {text}\n")
        except OSError:
            pass

    def event(self, kind, **data):
        """Session log while listening: what the AI did and what the operator corrected."""
        j = self.journal
        if j:
            try:
                j.write(json.dumps({"t": round(time.time(), 3), "kind": kind, **data}) + "\n")
                j.flush()
            except (OSError, ValueError):
                pass

    # ---- slides -------------------------------------------------------
    def _valid(self, song_id, slide):
        song = self.songs.get(song_id)
        return song is not None and 0 <= slide < len(songlib.flat(song))

    def go(self, song_id, slide, by="operator"):
        """Put a slide on air. The slide after it is staged in preview."""
        with self.lock:
            if not self._valid(song_id, slide):
                return
            song = self.songs[song_id]
            self.live = {"song": song_id, "slide": slide}
            self.slide_hidden, self.props["logo"] = False, False
            self.preview = ({"song": song_id, "slide": slide + 1, "by": "next"}
                            if self._valid(song_id, slide + 1) else None)
            if by == "auto":
                self.say(f"Auto: {song['title']}, slide {slide + 1}", "ai")
            elif self.rec_cues is not None and self.audio.get("song") == song_id:
                t = round(self.rec_clock(), 2)
                self.rec_cues.append({"slide": slide, "t": t})
                self.say(f"Cue saved: slide {slide + 1} at {int(t // 60)}:{int(t % 60):02d}", "rec")
            section = songlib.flat(song)[slide]["section"]
        self.event("slide", song=song_id, slide=slide, by=by)
        if by != "auto" and self.on_operator:
            self.on_operator(song_id, slide)  # the AI takes the operator's position as the truth
        if self.on_section:
            self.on_section(section, song_id)      # lighting follows the section
        self.changed()

    def set_preview(self, song_id, slide, by="operator"):
        with self.lock:
            if not self._valid(song_id, slide):
                return
            self.preview = {"song": song_id, "slide": slide, "by": by}
        self.changed()

    def take(self):
        with self.lock:
            p = self.preview
        if p:
            self.go(p["song"], p["slide"], by="take-ai" if p["by"] == "ai" else "operator")

    AUTO_MIN = 0.7      # in Auto, a jump (anything but the next slide) below this only stages Preview

    def ai_slide(self, song_id, slide, why="", confidence=1.0, evidence=None):
        """The engine thinks this slide should be showing now."""
        with self.lock:
            mode = self.mode
            already = self.live == {"song": song_id, "slide": slide} and not self.slide_hidden
            next_one = self.live["song"] == song_id and self.live["slide"] is not None and slide == self.live["slide"] + 1
            # Singers do not go back one slide; similar words on neighbouring slides do. Real repeats jump further.
            back_one = self.live["song"] == song_id and self.live["slide"] is not None and slide == self.live["slide"] - 1
        self.event("ai", song=song_id, slide=slide, why=why, mode=mode, confidence=round(confidence, 2),
                   next=next_one, shown=not already, **(evidence or {}))
        if already:
            return
        if mode == "auto" and (back_one or (not next_one and confidence < self.AUTO_MIN)):
            self.set_preview(song_id, slide, by="ai")      # not sure enough to put it on screen
        elif mode == "auto":
            self.go(song_id, slide, by="auto")
        elif mode == "assist":
            self.set_preview(song_id, slide, by="ai")      # the operator presses Take

    def clear_ai_preview(self, notify=True):
        with self.lock:
            if self.preview and self.preview["by"] == "ai":
                self.preview = None
        if notify:
            self.changed()

    def step(self, delta):
        with self.lock:
            sid, i = self.live["song"], self.live["slide"]
        if sid is not None and i is not None:
            self.go(sid, i + delta)

    def set_mode(self, mode):
        if mode in ("manual", "assist", "auto"):
            with self.lock:
                self.mode = mode
            self.say(f"Slides: {mode}")
            self.clear_ai_preview()

    # ---- layers -------------------------------------------------------
    def clear(self, layer):
        with self.lock:
            if layer in ("all", "slide"):
                self.slide_hidden = True
            if layer in ("all", "media"):
                self.media_layer = None
            if layer in ("all", "props"):
                self.props = {"logo": False, "timer": None}
            if layer in ("all", "messages"):
                self.message["on"] = False
            if layer == "all":
                self.black = False
        self.changed()

    def set_black(self, on=None):
        with self.lock:
            self.black = (not self.black) if on is None else bool(on)
        self.changed()

    def set_prop(self, key, value):
        with self.lock:
            if key == "logo":
                self.props["logo"] = bool(value)
            elif key == "timer":
                self.props["timer"] = value if self._timer(value) else None
        self.changed()

    def play_media(self, mid, loop=None):
        with self.lock:
            m = self._media(mid)
            if not m:
                return
            self.media_layer = {"id": mid, "loop": m["kind"] == "video" if loop is None else bool(loop)}
            self.black = False
        self.changed()

    # ---- theme and messages -------------------------------------------
    def set_theme(self, key, value):
        with self.lock:
            allowed = THEME_VALUES.get(key, ())
            if key == "bg":
                ok = value in PRESET_BGS or (value.startswith("media:") and self._media(value[6:]))
            elif key == "color":
                ok = isinstance(value, str) and len(value) == 7 and value.startswith("#")
            else:
                ok = value in allowed
            if not ok:
                return
            self.theme[key] = value
            self._save_settings()
        self.changed()

    def set_message(self, on=None, text=None, stage=False):
        with self.lock:
            m = self.stage_message if stage else self.message
            if text is not None:
                m["text"] = str(text)[:240]
            if on is not None:
                m["on"] = bool(on) and bool(m["text"].strip())
            self._save_settings()
        self.changed()

    def set_stage(self, key, value):
        with self.lock:
            if key == "timer":
                self.stage["timer"] = value if self._timer(value) else None
            elif key in STAGE_DEFAULT:
                self.stage[key] = bool(value)
            self._save_settings()
        self.changed()

    # ---- timers -------------------------------------------------------
    def timer_add(self, name="Countdown", seconds=300):
        with self.lock:
            t = {"id": uuid.uuid4().hex[:6], "name": name, "duration": int(seconds),
                 "running": False, "ends_at": None, "left": int(seconds)}
            self.timers.append(t)
            self._save_settings()
        self.changed()

    def timer_set(self, tid, name=None, seconds=None):
        with self.lock:
            t = next((t for t in self.timers if t["id"] == tid), None)
            if not t:
                return
            if name is not None:
                t["name"] = str(name)[:40] or "Timer"
            if seconds is not None:
                t.update(duration=max(0, int(seconds)), left=max(0, int(seconds)), running=False, ends_at=None)
            self._save_settings()
        self.changed()

    def timer_cmd(self, tid, cmd):
        with self.lock:
            t = next((t for t in self.timers if t["id"] == tid), None)
            if not t:
                return
            now = time.time()
            if cmd == "start" and not t["running"]:
                t.update(running=True, ends_at=now + t["left"])
            elif cmd == "pause" and t["running"]:
                t.update(running=False, left=t["ends_at"] - now, ends_at=None)
            elif cmd == "reset":
                t.update(running=False, ends_at=None, left=t["duration"])
            self._save_settings()
        self.changed()

    def timer_delete(self, tid):
        with self.lock:
            self.timers = [t for t in self.timers if t["id"] != tid]
            if self.props["timer"] == tid:
                self.props["timer"] = None
            if self.stage["timer"] == tid:
                self.stage["timer"] = None
            self._save_settings()
        self.changed()

    # ---- settings -----------------------------------------------------
    def set_ai(self, key, value):
        with self.lock:
            if key in ("music", "lyrics"):
                self.ai[key] = bool(value)
            elif key == "model" and value in ("tiny.en", "base.en", "small.en", *songlib.custom_models()):
                self.ai[key] = value
            else:
                return
            self._save_settings()
        self.changed()

    def set_osc(self, enabled=None, port=None):
        with self.lock:
            if enabled is not None:
                self.osc["enabled"] = bool(enabled)
            if port is not None:
                self.osc["port"] = min(65535, max(1024, int(port)))
            self._save_settings()
        self.changed()

    def set_module(self, mid, on):
        with self.lock:
            self.modules[mid] = bool(on)
            self._save_settings()

    def set_remote(self, enabled=None, renew_pin=False):
        with self.lock:
            if enabled is not None:
                self.remote["enabled"] = bool(enabled)
            if renew_pin:                 # signs out every paired iPad and phone
                self.remote["pin"] = new_pin()
            self._save_settings()
        self.changed()

    # ---- inputs -------------------------------------------------------
    def select_input(self, source, device=None, path=None, channel=None):
        with self.lock:
            if source == "file" and path in self.files:
                self.input = {"source": "file", "path": path}
            elif source == "mic":
                d = next((d for d in self.devices if d["id"] == device), None)
                ch = channel if isinstance(channel, int) and d and 0 <= channel < d["channels"] else None
                self.input = {"source": "mic", "device": device, "channel": ch, "name": d["name"] if d else None}
        self.changed()

    def add_file(self, path):
        with self.lock:
            if not Path(path).is_file():
                self.say(f"File not found: {path}", "warn")
            else:
                if path not in self.files:
                    self.files.append(path)
                    self._save_settings()
                self.input = {"source": "file", "path": path}
        self.changed()

    def remove_file(self, path):
        with self.lock:
            if path in self.files:
                self.files.remove(path)
                self._save_settings()
            if self.input.get("path") == path:
                default = next((d["id"] for d in self.devices if d["default"]), None)
                self.input = {"source": "mic", "device": default}
        self.changed()

    # ---- playlists ----------------------------------------------------
    def active_playlist(self):
        with self.lock:
            return next((p for p in self.playlists["lists"] if p["id"] == self.playlists["active"]), None)

    @property
    def setlist(self):
        """Song ids of the active playlist, in order (what the listener searches)."""
        p = self.active_playlist()
        return [i["id"] for i in p["items"] if i["type"] == "song" and i["id"] in self.songs] if p else []

    def set_setlist(self, ids):
        """Replace the active playlist with these songs (kept for older callers and tests)."""
        p = self.active_playlist()
        if p:
            self.playlist_items(p["id"], [{"type": "song", "id": i} for i in ids])

    def playlist_new(self, name="New Playlist"):
        with self.lock:
            pid = uuid.uuid4().hex[:8]
            self.playlists["lists"].append({"id": pid, "name": str(name)[:60] or "Playlist", "items": []})
            self.playlists["active"] = pid
            self._save_playlists()
        self.library_changed()

    def playlist_rename(self, pid, name):
        with self.lock:
            for p in self.playlists["lists"]:
                if p["id"] == pid:
                    p["name"] = str(name)[:60] or p["name"]
            self._save_playlists()
        self.library_changed()

    def playlist_delete(self, pid):
        with self.lock:
            self.playlists["lists"] = [p for p in self.playlists["lists"] if p["id"] != pid]
            if not self.playlists["lists"]:
                self.playlists["lists"].append({"id": uuid.uuid4().hex[:8], "name": "Playlist", "items": []})
            if self.playlists["active"] == pid:
                self.playlists["active"] = self.playlists["lists"][0]["id"]
            self._save_playlists()
        self.library_changed()

    def playlist_activate(self, pid):
        with self.lock:
            if any(p["id"] == pid for p in self.playlists["lists"]):
                self.playlists["active"] = pid
                self._save_playlists()
        self.library_changed()

    def playlist_items(self, pid, items):
        clean = []
        for it in items:
            t = it.get("type")
            if t == "song" and it.get("id") in self.songs:
                clean.append({"type": "song", "id": it["id"]})
            elif t == "media" and self._media(it.get("id")):
                clean.append({"type": "media", "id": it["id"]})
            elif t == "header":
                clean.append({"type": "header", "text": str(it.get("text", ""))[:60] or "Section"})
        with self.lock:
            for p in self.playlists["lists"]:
                if p["id"] == pid:
                    p["items"] = clean
            self._save_playlists()
        self.library_changed()

    # ---- library ------------------------------------------------------
    def save_song(self, song_id, title, artist="", text="", **extra):
        with self.lock:
            title = (title or "").strip() or "Untitled"
            fields = {k: extra[k] for k in ("ccli", "key", "bpm") if k in extra}
            arrangement = [a for a in extra.get("arrangement", []) if isinstance(a, str) and a.strip()]
            if song_id in self.songs:
                s = self.songs[song_id]
                if (text != s["text"] or arrangement != s.get("arrangement", [])) and s.get("cues"):
                    s["cues"] = []           # slide numbers changed: cues are stale
                    self.say(f"Slides of “{title}” changed: cues cleared, record it again", "warn")
                s.update(title=title, artist=artist, text=text, arrangement=arrangement, **fields)
            else:
                s = songlib.new_song(title, self.songs, artist, text, **fields)
                s["arrangement"] = arrangement
                self.songs[s["id"]] = s
            songlib.save(s)
        self.library_changed()
        return s["id"]

    def import_songs(self, paths):
        added = []
        for p in paths:
            try:
                title, artist, text = songlib.import_file(p)
            except Exception as e:                      # one bad file never stops the rest
                self.say(f"Could not import {Path(p).name}: {e}", "warn")
                continue
            if text.strip():
                added.append(self.save_song(None, title, artist, text))
        if added:
            self.say(f"Imported {len(added)} song{'s' * (len(added) != 1)}")
            self.changed()
        return added

    def delete_song(self, song_id):
        with self.lock:
            if self.songs.pop(song_id, None) is None:
                return
            songlib.delete(song_id)
            for p in self.playlists["lists"]:
                p["items"] = [i for i in p["items"] if not (i["type"] == "song" and i["id"] == song_id)]
            self._save_playlists()
            if self.live["song"] == song_id:
                self.live = {"song": None, "slide": None}
            if self.preview and self.preview["song"] == song_id:
                self.preview = None
        self.library_changed()

    def forget(self, song_id):
        with self.lock:
            s = self.songs.get(song_id)
            if not s:
                return
            s["ref"], s["cues"] = None, []
            songlib.save(s)
            songlib.delete_ref(song_id)
            self.say(f"Forgot the recording of “{s['title']}”")
        self.library_changed()

    # ---- media --------------------------------------------------------
    def media_add(self, paths):
        n = 0
        with self.lock:
            known = {m["path"] for m in self.media}
            for p in paths:
                kind = songlib.media_kind(p)
                if kind and Path(p).is_file() and p not in known:
                    self.media.append({"id": uuid.uuid4().hex[:8], "name": Path(p).stem, "path": p, "kind": kind})
                    n += 1
            songlib.save_media(self.media)
        if n:
            self.say(f"Added {n} media item{'s' * (n != 1)}")
        self.library_changed()

    def media_remove(self, mid):
        with self.lock:
            self.media = [m for m in self.media if m["id"] != mid]
            songlib.save_media(self.media)
            if self.media_layer and self.media_layer["id"] == mid:
                self.media_layer = None
            if self.theme["bg"] == f"media:{mid}":
                self.theme["bg"] = "aurora"
                self._save_settings()
            for p in self.playlists["lists"]:
                p["items"] = [i for i in p["items"] if not (i["type"] == "media" and i["id"] == mid)]
            self._save_playlists()
        self.library_changed()

    def media_path(self, mid):
        m = self._media(mid)
        return m["path"] if m else None
