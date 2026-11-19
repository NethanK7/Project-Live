"""Show state: the single source of truth.

Everything that changes what is on screen goes through this class,
whether it came from an operator click or from the listening engine.

Two slots, like a vision mixer:
  preview - the slide that is staged next
  live    - the slide the audience sees (Program)
"Take" moves preview to live.
"""
import json
import threading
import time
from collections import deque
from pathlib import Path

from . import songs as songlib

LOOK_DEFAULT = {"bg": "aurora", "align": "center", "size": "m"}
LOOK_VALUES = {"bg": ("aurora", "sunset", "deep", "none"), "align": ("center", "lower"), "size": ("s", "m", "l")}


def settings_path():
    return songlib.SONG_DIR.parent / "settings.json"


class Show:
    def __init__(self, publish=lambda msg: None):
        self.lock = threading.RLock()
        self.publish = publish            # callable(dict); safe from any thread
        self.songs = songlib.load_all()
        self.setlist = [i for i in songlib.load_setlist() if i in self.songs]   # ordered song ids
        self.live = {"song": None, "slide": None}
        self.preview = None               # {"song", "slide", "by": next | operator | ai}
        self.blank = "none"               # none | clear (hide lyrics) | black
        self.mode = "manual"              # manual | assist | auto
        self.audio = {"mode": "idle"}     # what the listener is doing
        self.log = deque(maxlen=40)
        self.rec_cues = None              # cues being captured while recording
        self.rec_clock = None             # () -> seconds into the recording
        self.devices = []
        self.providers = {}               # name -> () -> dict, merged into every snapshot
        self.on_section = None            # called with the section name when Program changes
        self.input = {"source": "mic", "device": None}     # the selected audio input
        saved = json.loads(settings_path().read_text()) if settings_path().exists() else {}
        self.look = {**LOOK_DEFAULT, **saved.get("look", {})}
        self.message = {"on": False, "text": saved.get("message", "")}
        self.logo = False
        self.files = [f for f in saved.get("files", []) if Path(f).exists()]   # audio-file inputs

    def _save_settings(self):
        settings_path().write_text(json.dumps(
            {"look": self.look, "message": self.message["text"], "files": self.files}, indent=2))

    # ---- output -------------------------------------------------------
    def _slide(self, ref):
        out = {"text": "", "next": "", "title": "", "section": ""}
        song = self.songs.get(ref["song"]) if ref else None
        if song and ref["slide"] is not None:
            slides = songlib.flat(song)
            i = ref["slide"]
            if 0 <= i < len(slides):
                out.update(text=slides[i]["text"], section=slides[i]["section"], title=song["title"],
                           next=slides[i + 1]["text"] if i + 1 < len(slides) else "")
        return out

    def snapshot(self):
        with self.lock:
            out = self._slide(self.live)
            out.update(blank=self.blank, look=dict(self.look), logo=self.logo,
                       message=self.message["text"] if self.message["on"] else "")
            pre = self._slide(self.preview)
            pre.update(blank="none", look=dict(self.look), logo=False, message="")
            return {"type": "state",
                    "songs": [songlib.public(s) for s in self.songs.values()],
                    "setlist": list(self.setlist),
                    "live": dict(self.live), "preview": dict(self.preview) if self.preview else None,
                    "blank": self.blank, "mode": self.mode, "audio": dict(self.audio),
                    "look": dict(self.look), "message": dict(self.message), "logo": self.logo,
                    "output": out, "preview_output": pre,
                    "devices": self.devices, "files": list(self.files), "input": dict(self.input),
                    "log": list(self.log),
                    **{name: fn() for name, fn in self.providers.items()}}

    def changed(self):
        self.publish(self.snapshot())

    def say(self, text, kind="info"):
        with self.lock:
            self.log.appendleft({"t": time.strftime("%H:%M:%S"), "text": text, "kind": kind})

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
            self.blank, self.logo = "none", False
            self.preview = ({"song": song_id, "slide": slide + 1, "by": "next"}
                            if self._valid(song_id, slide + 1) else None)
            if by == "auto":
                self.say(f"Auto: {song['title']}, slide {slide + 1}", "ai")
            elif self.rec_cues is not None and self.audio.get("song") == song_id:
                t = round(self.rec_clock(), 2)
                self.rec_cues.append({"slide": slide, "t": t})
                self.say(f"Cue saved: slide {slide + 1} at {int(t // 60)}:{int(t % 60):02d}", "rec")
            section = songlib.flat(song)[slide]["section"]
        if self.on_section:
            self.on_section(section)      # lighting follows the section
        self.changed()

    def set_preview(self, song_id, slide, by="operator"):
        with self.lock:
            if not self._valid(song_id, slide):
                return
            self.preview = {"song": song_id, "slide": slide, "by": by}
        self.changed()

    def take(self):
        """Preview goes live."""
        with self.lock:
            p = self.preview
        if p:
            self.go(p["song"], p["slide"])

    def ai_slide(self, song_id, slide):
        """The engine thinks this slide should be showing now."""
        with self.lock:
            mode = self.mode
            already = self.live == {"song": song_id, "slide": slide}
        if mode == "auto":
            self.go(song_id, slide, by="auto")
        elif mode == "assist" and not already:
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

    def set_blank(self, value):
        with self.lock:
            self.blank = "none" if self.blank == value else value
        self.changed()

    def set_mode(self, mode):
        if mode in ("manual", "assist", "auto"):
            with self.lock:
                self.mode = mode
            self.clear_ai_preview()

    # ---- layers and look ------------------------------------------------
    def set_look(self, key, value):
        if value in LOOK_VALUES.get(key, ()):
            with self.lock:
                self.look[key] = value
                self._save_settings()
            self.changed()

    def set_message(self, on=None, text=None):
        with self.lock:
            if text is not None:
                self.message["text"] = str(text)[:200]
            if on is not None:
                self.message["on"] = bool(on) and bool(self.message["text"].strip())
            self._save_settings()
        self.changed()

    def set_logo(self, on):
        with self.lock:
            self.logo = bool(on)
        self.changed()

    # ---- inputs -------------------------------------------------------
    def select_input(self, source, device=None, path=None):
        with self.lock:
            if source == "file" and path in self.files:
                self.input = {"source": "file", "path": path}
            elif source == "mic":
                self.input = {"source": "mic", "device": device}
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

    # ---- setlist ------------------------------------------------------
    def set_setlist(self, ids):
        with self.lock:
            self.setlist = [i for i in ids if i in self.songs]
            songlib.save_setlist(self.setlist)
        self.changed()

    # ---- library ------------------------------------------------------
    def save_song(self, song_id, title, artist, text):
        with self.lock:
            title = title.strip() or "Untitled"
            if song_id in self.songs:
                s = self.songs[song_id]
                if text != s["text"] and s.get("cues"):
                    s["cues"] = []           # slide numbers changed: cues are stale
                    self.say(f"Lyrics of “{title}” changed: cues cleared, record it again", "warn")
                s.update(title=title, artist=artist, text=text)
            else:
                s = {"id": songlib.slugify(title, self.songs), "title": title,
                     "artist": artist, "text": text, "cues": [], "ref": None}
                self.songs[s["id"]] = s
            songlib.save(s)
        self.changed()
        return s["id"]

    def delete_song(self, song_id):
        with self.lock:
            if self.songs.pop(song_id, None):
                songlib.delete(song_id)
                self.setlist = [i for i in self.setlist if i != song_id]
                songlib.save_setlist(self.setlist)
                if self.live["song"] == song_id:
                    self.live = {"song": None, "slide": None}
                if self.preview and self.preview["song"] == song_id:
                    self.preview = None
        self.changed()

    def forget(self, song_id):
        with self.lock:
            s = self.songs.get(song_id)
            if s:
                s["ref"], s["cues"] = None, []
                songlib.save(s)
                songlib.delete_ref(song_id)
                self.say(f"Forgot the recording of “{s['title']}”")
        self.changed()
