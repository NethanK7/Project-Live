"""The listener: turns audio into show events.

Two jobs, one at a time:
  record - "teach" a song: save the audio as that song's reference and
           remember when the operator clicked each slide (the cues)
  listen - two detectors run side by side:
           music  - identify which learned song is playing from its notes,
                    follow the position, fire the recorded slide cues
           lyrics - a speech model hears the words being sung and finds
                    the song and slide from the typed lyrics alone
           When the music detector is following a song that has cues, it
           drives the slides and the lyrics only confirm. Otherwise the
           lyrics drive.
"""
import bisect
import json
import queue
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction

import numpy as np
import soundfile as sf

from ...model import songs as songlib
from ...recognition.lyrics import LyricIndex, LyricTracker, Transcriber
from ...recognition.music.features import HOP, SR, cens, estimate_key, estimate_tempo, profile
from ...recognition.music.identify import identify, signed
from ...recognition.music.stream import StreamingChroma, frame_time, stream_features
from ...recognition.music.track import OnlineTracker
from ..sound.devices import FileSource, MicSource

FPS = SR / HOP                # ~10.8 frames per second

# Tunables. All of these show up in the Activity log so they can be tuned on real audio.
IDENT_SEC = 5.0               # music needed before the first identification (8 -> 5: first slide 3 s sooner, no wrong song in tests)
RETRY_SEC = 4.0               # wait between identification attempts
RING_SEC = 10.0               # audio kept for identification
SILENCE_RMS = 0.004           # below this a block counts as silence (about -48 dBFS)
COST_MAX = 0.10               # identification: worst acceptable match cost
CONF_MIN = 0.15               # identification: required lead over the runner-up
LOST_MATCH = 0.60             # following: match quality below this means "lost"
LOST_SEC = 6.0                # ... for this long
EXPECT_BONUS = 0.85           # the next setlist song's cost is multiplied by this
LEAD_SEC = 0.4                # show a slide this much before its cue
LYRIC_EVERY = 0.6             # seconds between speech-model runs
LYRIC_WIN = 3.5               # seconds of audio each run hears (shorter = faster slide changes)
CUE_BACK = 2.0                # a lyric decision lands about this long after the slide's first word (measured)
CLIP_AT = 0.98                # a sample this close to full scale counts as clipped
CLIP_WARN = 5                 # clipped blocks within a few seconds before warning the operator

_models, _models_lock = {}, threading.Lock()


def get_transcriber(model):
    """Speech models are big: load each once per app run and keep it."""
    with _models_lock:
        if model not in _models:
            local = songlib.base() / "models" / model           # a model you trained (see training/)
            _models[model] = Transcriber(str(local) if (local / "model.bin").exists() else model)
        return _models[model]


def slide_at(cues, t):
    """cues = sorted [(time, slide)]. Slide that should be up at time t."""
    i = bisect.bisect_right(cues, (t, 1 << 30)) - 1
    return cues[i][1] if i >= 0 else None


def auto_cues(y, song_id, slides, transcribe):
    """Slide cues for a taught recording nobody clicked through: replay it through the
    lyric follower exactly as the live listener hears it, and keep every slide change."""
    from scipy.signal import resample_poly
    y16 = resample_poly(y, 320, 441)                     # 22.05 kHz -> 16 kHz
    win, step = int(LYRIC_WIN * 16000), int(LYRIC_EVERY * 16000)
    tracker = LyricTracker(LyricIndex([{"song_id": song_id, "title": "", "slides": slides}]), expected=song_id)
    cues = []
    for end in range(win, len(y16) + 1, step):
        chunk = y16[end - win:end]
        if np.sqrt(np.mean(chunk ** 2)) < SILENCE_RMS:
            continue
        r = tracker.update(transcribe(chunk))
        # A teaching run plays the song once through, so slides only move forward: a step back is a misheard echo.
        if r and (not cues or r["slide"] > cues[-1]["slide"]):
            cues.append({"slide": r["slide"], "t": round(max(0.0, end / 16000 - CUE_BACK), 2)})
    return cues


def load_refs(show):
    refs = []
    with show.lock:
        # With a setlist, only today's songs are candidates. Fewer candidates
        # means faster and safer identification.
        pool = [show.songs[i] for i in dict.fromkeys(show.setlist)] or list(show.songs.values())
        learned = [s for s in pool if s.get("ref")]
    for s in learned:
        path = songlib.REF_DIR / f"{s['id']}.npz"
        if not path.exists():
            continue
        d = np.load(path)
        refs.append({"song_id": s["id"], "title": s["title"], "cens": d["cens"],
                     "profile": d["prof"], "track": d["track"],
                     "duration": s["ref"]["duration"],
                     "cues": sorted((c["t"], c["slide"]) for c in s.get("cues", []))})
    return refs


class Listener:
    def __init__(self, show):
        self.show = show
        self.mode = "idle"
        self.thread = self.source = self.q = self.ltrack = None   # ltrack: a slide click before any listening must not crash
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.lpool = ThreadPoolExecutor(max_workers=1)    # speech model, never blocks the music side
        self._halt = threading.Event()
        self._ctl = threading.RLock()        # one start/stop at a time
        # events: "idle" after recording or listening ends, "level" with every block's loudness
        show.events.on("operator", self.operator_moved)    # a person moved the slides
        self.input_key = None

    # ---- control ------------------------------------------------------
    def start(self, *args, **kw):
        """mode: record | listen | monitor (level meter only)."""
        with self._ctl:
            return self._start(*args, **kw)

    def stop(self):
        with self._ctl:
            self._stop()

    def _start(self, mode, source="mic", device=None, path=None, song=None, speed=1.0, play=True,
               channel=None, name=None):
        self._stop()
        show = self.show
        if mode == "record" and song not in show.songs:
            raise ValueError("Select a song to record")
        if source == "file" and not path:
            raise ValueError("Choose an audio file first")
        ai = dict(show.ai)
        listen = mode == "listen"
        self.refs = load_refs(show) if listen and ai["music"] else []
        with show.lock:
            pool = [show.songs[i] for i in dict.fromkeys(show.setlist)] or list(show.songs.values())
            self.lyric_songs = [{"song_id": s["id"], "title": s["title"],
                                 "slides": [x["text"] for x in songlib.flat(s)]}
                                for s in pool if s["text"].strip()] if listen and ai["lyrics"] else []
        # The same song imported twice would tie with itself and never be named: keep the first copy.
        first = {}
        for s in self.lyric_songs:
            first.setdefault(tuple(s["slides"]), s)
        self.lyric_songs = list(first.values())
        if listen and not self.refs and not self.lyric_songs:
            raise ValueError("Nothing to listen for. Turn on Lyrics in the AI panel, or record a song (Teach)."
                             if not ai["lyrics"] else "Add songs with lyrics to the playlist first.")
        self.model = ai["model"]
        self.done = set()                    # setlist songs already played this session

        self.q, self._halt = queue.Queue(maxsize=4000), threading.Event()
        self.chroma, self.n, self.level, self.peak = StreamingChroma(), 0, 0.0, 0.0
        self.clip_at, self.clip_hits, self.clip_warned = -10**6, 0, -10**6
        self.asr_sec, self.slow_n, self.slow_warned = 0.0, 0, False
        self.live_key, self.tempo, self._tempo_fut, self._tempo_next = None, None, None, int(4 * FPS)
        self._key_hist = deque(maxlen=int(6 * FPS))
        self.rec, self.rec_song = [], song
        self.sync = source == "file" and not speed    # unpaced file (tests): identify inline
        self.ring = deque(maxlen=int(RING_SEC * FPS))
        self.lring = deque(maxlen=int(LYRIC_WIN * FPS))
        self.lfut, self.lstate, self.heard, self.lnext, self.lloud = None, "off", "", 0, deque(maxlen=int(LYRIC_EVERY * FPS))
        self.ltrack = None
        self._search()
        src = FileSource(self.q, path, speed, play) if source == "file" else MicSource(self.q, device, channel, name)
        src.start()
        self.source, self.mode = src, mode
        self.input_key = f"file:{path}" if source == "file" else f"mic:{device}"
        self.lost_since = None
        if mode == "monitor":                 # just the level meter: no show changes
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()
            return
        if self.lyric_songs:
            self.ltrack = LyricTracker(LyricIndex(self.lyric_songs), expected=self._expected())
            self.lstate = "loading"
            self.lfut = self.lpool.submit(get_transcriber, self.model)
        if mode == "listen":
            self._open_journal()
        with show.lock:
            show.audio = {"mode": mode, "source": source, "song": song}
            if mode == "record":
                show.rec_cues, show.rec_clock = [], lambda: self.n * HOP / SR
        title = show.songs[song]["title"] if song else ""
        where = "in the playlist" if show.setlist else "in the library"
        what = []
        if self.refs:
            what.append(f"music of {len(self.refs)} learned song{'s' * (len(self.refs) != 1)}")
        if self.lyric_songs:
            what.append(f"lyrics of {len(self.lyric_songs)} song{'s' * (len(self.lyric_songs) != 1)}")
        show.say(f"Recording “{title}”: click each slide as it is sung" if mode == "record"
                 else f"Listening for {' and '.join(what)} {where}", "rec" if mode == "record" else "ai")
        show.changed()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _stop(self):
        t = self.thread
        if t is None or not t.is_alive():
            return
        self._halt.set()
        if t is not threading.current_thread():
            t.join(timeout=15)

    def join(self):
        if self.thread:
            self.thread.join()

    # ---- worker thread --------------------------------------------------
    def _run(self):
        buf = np.zeros(0, dtype=np.float32)
        ratio = Fraction(SR, self.source.sr)
        while not self._halt.is_set():
            try:
                chunk = self.q.get(timeout=0.2)
            except queue.Empty:
                self._check_input()
                continue
            if chunk is None:                      # file finished
                break
            if ratio != 1:
                from scipy.signal import resample_poly
                chunk = resample_poly(chunk, ratio.numerator, ratio.denominator).astype(np.float32)
            buf = np.concatenate([buf, chunk])
            while len(buf) >= HOP:
                self._on_block(buf[:HOP])
                buf = buf[HOP:]
        self._finish()

    def _check_input(self):
        """The interface was unplugged or stopped: say so, and keep trying to get it back."""
        if self.source.alive():
            if self.lost_since is not None:
                self.lost_since = None
                self.show.say("Audio input is back", "ai")
                self.show.changed()
            return
        now = time.monotonic()
        if self.lost_since is None:
            self.lost_since = now
            self.next_retry = now
            if self.mode != "monitor":
                self.show.say("Audio input lost: reconnecting…", "warn")
                self.show.changed()
        if now >= self.next_retry:
            self.next_retry = now + 2.0
            self.source.stop()
            try:
                self.source.start(rescan=True)
            except Exception:
                pass

    def _finish(self):
        show, mode = self.show, self.mode
        self.source.stop()
        self.mode = "idle"
        self.live_key, self.tempo = None, None
        if mode == "monitor":
            return
        if mode == "record":
            self._save_recording()
        else:
            show.say("Stopped listening")
            self._close_journal()
        with show.lock:
            show.audio, show.rec_cues, show.rec_clock = {"mode": "idle"}, None, None
        show.clear_ai_preview(notify=False)
        show.changed()
        show.publish({"type": "live", "mode": "idle"})
        self.show.events.emit("idle")

    def _on_block(self, block):
        self.n += 1
        rms = float(np.sqrt(np.mean(block ** 2)))
        self.level = max(rms, self.level * 0.85)
        self.peak = max(self.peak, rms)
        self.show.events.emit("level", rms)
        self.show.events.emit("audio", block)         # the lights hear the band part by part
        self._check_clip(block)
        if self.mode == "monitor":
            if self.n % 2 == 0:
                self.show.publish({"type": "live", "mode": "monitor", "input": self.input_key,
                                   "level_db": round(20 * np.log10(self.level + 1e-6), 1), "clip": self._clipping()})
            return
        x = self.chroma.push(block)
        if self.mode == "record":
            self.rec.append(block.copy())
        else:
            loud = rms > SILENCE_RMS
            self.ring.append(block.copy())
            if loud:
                self._key_hist.append(self.chroma.ema.copy())
                if self.n % int(FPS) == 0 and len(self._key_hist) >= int(2 * FPS):
                    self.live_key = estimate_key(np.mean(self._key_hist, axis=0))
                if not self.sync and self._tempo_fut is None and self.n >= self._tempo_next and len(self.ring) >= int(4 * FPS):
                    self._tempo_next = self.n + int(2.5 * FPS)
                    self._tempo_fut = self.pool.submit(estimate_tempo, np.concatenate(list(self.ring)[-int(8 * FPS):]))
            if self._tempo_fut is not None and self._tempo_fut.done():
                try:
                    bpm = self._tempo_fut.result()
                    if bpm:
                        self.tempo = bpm
                except Exception:
                    pass
                self._tempo_fut = None
            if self.refs:
                self._listen(x, loud)
            if self.lyric_songs:
                self._lyrics(block, loud)
        if self.n == int(4 * FPS) and self.peak == 0 and self.source.kind == "mic":
            self.show.say("The microphone is completely silent. Check System Settings > "
                          "Privacy & Security > Microphone.", "warn")
            self.show.changed()
        if self.n % 2 == 0:
            self._publish_live()

    def _check_clip(self, block):
        """A clipped input distorts the vocal and wrecks recognition: tell the operator to lower the gain."""
        if float(np.abs(block).max()) < CLIP_AT:
            return
        self.clip_hits = self.clip_hits + 1 if self.n - self.clip_at < 3 * FPS else 1
        self.clip_at = self.n
        if self.clip_hits >= CLIP_WARN and self.n - self.clip_warned > 30 * FPS:
            self.clip_warned = self.n
            self.show.say("Input is clipping: lower the gain on the desk or interface", "warn")
            self.show.changed()

    def _clipping(self):
        return self.n - self.clip_at < 2 * FPS

    # ---- listen: search -> identify -> follow ---------------------------
    def _expected(self):
        """The next setlist song that has not been played yet (or None)."""
        known = {r["song_id"] for r in self.refs} | {s["song_id"] for s in self.lyric_songs}
        return next((i for i in self.show.setlist if i in known and i not in self.done), None)

    def _search(self, retry_now=False):
        self.status = "waiting"
        self.music_n = int(IDENT_SEC * FPS) if retry_now else 0
        self.attempts = 1 if retry_now else 0
        self.next_try = int(IDENT_SEC * FPS)
        self.quiet_n, self.fut, self.replay = 0, None, []
        self.tracker = self.cur = None
        self.pos, self.match, self.conf, self.shift = 0.0, 0.0, 0.0, 0

    def _listen(self, x, loud):
        if self.status == "following":
            return self._follow(x, loud)

        if loud:
            self.music_n, self.quiet_n = self.music_n + 1, 0
        else:
            self.quiet_n += 1
            if self.quiet_n > FPS:                 # a second of silence: start over
                self.music_n, self.attempts, self.next_try = 0, 0, int(IDENT_SEC * FPS)

        if self.fut is not None:                   # identification is running in the background
            self.replay.append(x)                  # keep the frames that arrive meanwhile
            if self.fut.done():
                self._on_ident()
            return

        if self.music_n >= self.next_try:
            y = np.concatenate(list(self.ring)[-min(len(self.ring), self.music_n):])
            # First attempt: the song cannot be further in than the music has been playing.
            limit = self.music_n / FPS * 1.3 + 2.0 if self.attempts == 0 else None
            self.status, self.replay = "identifying", []
            exp = self._expected()
            prior = {exp: EXPECT_BONUS} if exp else None      # favour the next setlist song
            self.fut = self.pool.submit(identify, y, self.refs, None, limit, prior)
            if self.sync:
                self.fut.exception()               # wait for it
                self._on_ident()

    def _on_ident(self):
        fut, self.fut = self.fut, None
        self.attempts += 1
        show = self.show
        try:
            r = fut.result()
        except Exception as e:
            show.say(f"Identification failed: {e}", "warn")
            self.status, self.next_try = "waiting", self.music_n + int(RETRY_SEC * FPS)
            return show.changed()
        ref = next(x for x in self.refs if x["song_id"] == r["song_id"])
        ok = r["cost"] <= COST_MAX and (len(self.refs) == 1 or r["confidence"] >= CONF_MIN)
        if not ok:
            self.status, self.next_try = "waiting", self.music_n + int(RETRY_SEC * FPS)
            show.say(f"No confident match yet (closest “{ref['title']}”, cost {r['cost']:.3f}, "
                     f"confidence {r['confidence']:.2f})", "ai")
            return show.changed()

        self.cur, self.shift, self.conf = ref, r["transposition"] % 12, r["confidence"]
        if ref["song_id"] in show.setlist:          # songs before this one count as played
            self.done.update(show.setlist[:show.setlist.index(ref["song_id"])])
        start = min(int(r["position_sec"] * FPS), ref["track"].shape[1] - 1)
        self.tracker = OnlineTracker(ref["track"], start_frame=start)
        self.status, self.match, self.low_n, self.quiet_n = "following", 0.8, 0, 0
        self.last_target = None
        p = r["position_sec"]
        show.event("identify", song=ref["song_id"], pos=p, shift=signed(self.shift), cost=r["cost"],
                   conf=r["confidence"])
        show.say(f"Identified “{ref['title']}” at {int(p // 60)}:{int(p % 60):02d} · key "
                 f"{signed(self.shift):+d} · cost {r['cost']:.3f} · confidence {r['confidence']:.2f}", "ai")
        if not ref["cues"]:
            show.say("This song has no slide cues, so slides will not move. Record it again "
                     "and click the slides while recording.", "warn")
        show.changed()
        replay, self.replay = self.replay, []
        for x in replay:                           # catch up on frames that arrived meanwhile
            self._follow(x, True)

    def _follow(self, x, loud):
        pos, cost = self.tracker.step(np.roll(x, -self.shift))
        self.pos = frame_time(pos)
        self.match = 0.97 * self.match + 0.03 * (1.0 - cost)
        self.quiet_n = 0 if loud else self.quiet_n + 1
        self.low_n = self.low_n + 1 if self.match < LOST_MATCH else 0

        target = slide_at(self.cur["cues"], self.pos + LEAD_SEC)
        if target is not None and target != self.last_target:
            self.last_target = target
            self.show.ai_slide(self.cur["song_id"], target)

        title = self.cur["title"]
        if pos >= self.tracker.N - 3:
            self.show.say(f"“{title}” finished", "ai")
            self.done.add(self.cur["song_id"])
            if self.ltrack:
                self.ltrack.expected = self._expected()
            self._search()
        elif self.quiet_n > 4 * FPS:
            self.show.say("Music stopped: waiting for the next song", "ai")
            self._search()
        elif self.low_n > LOST_SEC * FPS:
            self.show.event("lost", song=self.cur["song_id"], match=round(self.match, 3))
            self.show.say(f"Lost “{title}” (match {self.match:.2f}): searching again", "warn")
            self._search(retry_now=True)
        else:
            return
        self.show.clear_ai_preview()

    def _publish_live(self):
        cur = self.cur
        self.show.publish({
            "type": "live", "mode": self.mode, "input": self.input_key,
            "level_db": round(20 * np.log10(self.level + 1e-6), 1),
            "status": self.status if self.mode == "listen" else "recording",
            "song": cur["song_id"] if cur else None, "title": cur["title"] if cur else "",
            "shift": signed(self.shift) if cur else 0,
            "pos": round(self.pos, 2), "dur": cur["duration"] if cur else 0,
            "match": round(self.match, 3), "conf": round(self.conf, 2),
            "rec_t": round(self.n * HOP / SR, 1),
            "expect": self._expected() if self.mode == "listen" else None,
            "n_cues": len(self.show.rec_cues or []),
            "lyrics": self.lstate, "heard": self.heard,
            "lyric_song": self.ltrack.song if self.ltrack else None,
            "lyric_slide": self.ltrack.slide if self.ltrack else None,
            "confidence": round(float(self.ltrack.belief.max()), 2) if self.ltrack and self.ltrack.belief is not None else None,
            "clip": self._clipping(), "asr_ms": round(self.asr_sec * 1000),
            "live_key": self.live_key, "tempo": self.tempo,
        })

    def operator_moved(self, song_id, slide):
        """A person clicked a slide while we listen: that is where the band is."""
        t = self.ltrack
        if self.mode == "listen" and t is not None:
            t.place(song_id, slide)

    # ---- lyrics ---------------------------------------------------------
    def _transcribe(self, y, prompt=None):
        from scipy.signal import resample_poly
        t0 = time.monotonic()
        # prompt = the lines about to be sung: Whisper hears muddy singing as those words
        text = get_transcriber(self.model).text(resample_poly(y, 320, 441), prompt)   # 22.05 kHz -> 16 kHz
        self.asr_sec = time.monotonic() - t0
        return text

    def _lyrics(self, block, loud):
        self.lring.append(block)
        self.lloud.append(loud)
        if self.lfut is not None and self.lfut.done():
            self._on_lyrics()
        if (self.lstate == "ready" and self.lfut is None and self.n >= self.lnext
                and len(self.lring) >= 2 * FPS and sum(self.lloud) > 0.3 * len(self.lloud)):
            self.lnext = self.n + int(LYRIC_EVERY * FPS)
            self.lfut = self.lpool.submit(self._transcribe, np.concatenate(self.lring),
                                          self.ltrack.prompt() if self.ltrack else None)

    def _on_lyrics(self):
        fut, self.lfut = self.lfut, None
        show = self.show
        try:
            result = fut.result()
        except Exception as e:
            if self.lstate == "loading":
                self.lstate = "error"
                show.say(f"Speech model could not load ({e}). Lyrics are off; music matching still works.", "warn")
            else:
                show.say(f"Speech model error: {e}", "warn")
            return show.changed()
        if self.lstate == "loading":                 # that was the model loading
            self.lstate = "ready"
            show.say(f"Speech model ready ({self.model} on {'GPU' if get_transcriber(self.model).device != 'cpu' else 'CPU'})", "ai")
            return show.changed()
        # Slower than real time means every decision arrives later: say so once, with the fix.
        self.slow_n = self.slow_n + 1 if self.asr_sec > LYRIC_EVERY else 0
        if self.slow_n >= 5 and not self.slow_warned:
            self.slow_warned = True
            show.say(f"Speech model is falling behind ({self.asr_sec:.1f} s per window): "
                     "choose a smaller model in the AI panel", "warn")
            show.changed()
        self.heard = result
        if not result:
            return
        r = self.ltrack.update(result)
        show.event("heard", text=result, song=self.ltrack.song, slide=self.ltrack.slide,
                   asr_ms=round(self.asr_sec * 1000), level_db=round(20 * np.log10(self.level + 1e-6), 1),
                   **self.ltrack.stats)
        if not r:
            return
        title = next(s["title"] for s in self.lyric_songs if s["song_id"] == r["song"])
        music = self.status == "following" and self.cur and self.cur["cues"]
        if music and r["song"] == self.cur["song_id"]:
            return                                   # the music side is driving this song
        if music:
            show.say(f"Lyrics suggest “{title}” but the music matches “{self.cur['title']}”", "warn")
            return show.changed()
        if self.cur is None or self.status != "following":
            with show.lock:
                was = show.live["song"]
            if was != r["song"]:
                show.say(f"Lyrics: “{title}” ({r['score']}% match)", "ai")
        show.ai_slide(r["song"], r["slide"], why=f"lyrics: {r['why']}", confidence=r.get("belief", 1.0),
                      evidence=self.ltrack.stats)

    # ---- session log -------------------------------------------------------
    def _open_journal(self):
        try:
            d = songlib.base() / "sessions"
            d.mkdir(parents=True, exist_ok=True)
            self.show.journal = open(d / time.strftime("%Y%m%d-%H%M%S.jsonl"), "a")
            self.show.event("start", music=[r["song_id"] for r in self.refs],
                            lyrics=[s["song_id"] for s in self.lyric_songs], mode=self.show.mode)
        except OSError:
            self.show.journal = None

    def _close_journal(self):
        j, self.show.journal = self.show.journal, None
        if j:
            try:
                j.write(json.dumps({"t": round(time.time(), 3), "kind": "stop"}) + "\n")
                j.close()
            except (OSError, ValueError):
                pass

    # ---- record ---------------------------------------------------------
    def _save_recording(self):
        show = self.show
        y = np.concatenate(self.rec) if self.rec else np.zeros(0, dtype=np.float32)
        dur = len(y) / SR
        with show.lock:
            song = show.songs.get(self.rec_song)
            cues = sorted(show.rec_cues or [], key=lambda c: c["t"])
        if song is None:
            return
        if dur < 10:
            return show.say("Recording too short (under 10 s): nothing saved", "warn")
        if float(np.sqrt(np.mean(y ** 2))) < SILENCE_RMS:
            return show.say("Recording was silent: nothing saved. Check the input.", "warn")
        songlib.REF_DIR.mkdir(parents=True, exist_ok=True)
        sf.write(songlib.REF_DIR / f"{song['id']}.wav", y, SR)
        c = cens(y)
        np.savez_compressed(songlib.REF_DIR / f"{song['id']}.npz",
                            cens=c, prof=profile(c), track=stream_features(y))
        with show.lock:
            song["ref"], song["cues"] = {"duration": round(dur, 2)}, cues
            songlib.save(song)
        show.say(f"Learned “{song['title']}”: {int(dur // 60)}:{int(dur % 60):02d} of audio, "
                 f"{len(cues)} slide cue{'s' * (len(cues) != 1)}", "rec")
        slides = [x["text"] for x in songlib.flat(song)]
        if len(cues) < 2 and any(t.strip() for t in slides):
            # Teach without clicking: the speech model finds the slide times (queued behind any live listening).
            show.say("No slides clicked: finding the slide times from the lyrics…", "rec")
            self.lpool.submit(self._auto_cue, song["id"], y, slides, self.model)

    def _auto_cue(self, song_id, y, slides, model):
        show = self.show
        try:
            cues = auto_cues(y, song_id, slides, get_transcriber(model).text)
        except Exception as e:
            return show.say(f"Could not find slide times from the lyrics: {e}", "warn")
        with show.lock:
            song = show.songs.get(song_id)
            if song is None or len(song.get("cues", [])) >= 2:
                return                               # deleted, or the operator clicked cues meanwhile
            song["cues"] = cues
            songlib.save(song)
        show.say(f"Found {len(cues)} slide cues for “{song['title']}” from its lyrics: "
                 f"it now follows the music on its own", "rec")
        show.library_changed()
