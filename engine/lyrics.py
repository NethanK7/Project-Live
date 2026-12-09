"""Lyric recognition: find the song and the slide from the words being sung.

Transcriber  - a pretrained speech model (Whisper) turns a few seconds of
               audio into text. Singing over a band comes out as fragments
               with mistakes ("you're late is the highest" for "your name is
               the highest"), so everything after it is built for fragments.
LyricIndex   - finds where a fragment fits in a song: the fragment is aligned
               against every run of three consecutive slides, and the slide
               where the fragment ENDS is where the singer is now
LyricTracker - turns those hits into steady decisions: which song, which
               slide, when a slide is finished, and when a jump back (a
               repeated chorus) is real rather than an echo of old words

No recording of the song is needed: typed lyrics are enough.
"""
import re

import numpy as np
from rapidfuzz import fuzz

MIN_CHARS = 12               # shorter fragments are too easy to match by accident
MIN_WORDS = 3
SPAN = 3                     # slides per alignment window
ADVANCE_AT = 0.97            # fragment ends this far through a slide: the next one is due (tuned, scripts/tune_tracker.py)
SONG_OK = 80                 # score needed to name a song (0..100) ...
SONG_SURE = 90               # ... on one window; below this it takes two
SONG_MARGIN = 6              # lead required over the best other song
JUNK = {"thank you", "thanks for watching", "music", "you", "bye", "so", "oh", "applause"}
MODELS = ("tiny.en", "base.en", "small.en")


def norm(text):
    """Lower-case words only, so punctuation and case never matter."""
    return " ".join(re.findall(r"[a-z0-9']+", text.lower().replace("’", "'")))


NEED_SHORT, NEED_MID, NEED_LONG = 92, 84, 76     # fragment < 18, < 28, longer (characters)


def needed(heard):
    """Score a fragment must reach: short fragments must match almost exactly."""
    n = len(heard)
    return NEED_SHORT if n < 18 else NEED_MID if n < 28 else NEED_LONG


class Transcriber:
    """Speech to text with faster-whisper. Downloads the model on first use."""

    def __init__(self, model="base.en"):
        from faster_whisper import WhisperModel
        self.name = model
        # Apple Silicon GPU first (about 3x faster), then CPU.
        for device, compute in (("mps", "float16"), ("cpu", "int8")):
            try:
                self.model = WhisperModel(model, device=device, compute_type=compute)
                self.device = device
                break
            except Exception:
                continue
        else:
            raise RuntimeError(f"Could not load the speech model {model}")

    def text(self, y16k, prompt=None):
        try:
            return self._text(y16k, prompt)
        except Exception:
            if self.device == "cpu":
                raise
            # The GPU backend failed mid-service: carry on with the CPU.
            from faster_whisper import WhisperModel
            self.model = WhisperModel(self.name, device="cpu", compute_type="int8")
            self.device = "cpu"
            return self._text(y16k, prompt)

    def _text(self, y16k, prompt=None):
        segments, _ = self.model.transcribe(
            np.asarray(y16k, dtype=np.float32), language="en", beam_size=1, temperature=0.0,
            condition_on_previous_text=False, without_timestamps=True, vad_filter=False,
            initial_prompt=prompt or None)
        # Singing over a band often gets a high "no speech" score even when the
        # words are right, so trust the model's word confidence instead.
        parts = [s.text for s in segments
                 if s.compression_ratio < 2.4 and (s.avg_logprob > -1.0 or (s.no_speech_prob < 0.5 and s.avg_logprob > -1.3))]
        text = norm(re.sub(r"[\[(♪].*?[\])♪]", " ", " ".join(parts)))
        return "" if text in JUNK else text


class LyricIndex:
    """The lyrics of the candidate songs, ready to be matched.

    songs = [{"song_id": ..., "title": ..., "slides": [text, ...]}]
    """

    def __init__(self, songs):
        self.songs = {}
        for s in songs:
            slides = [norm(t) for t in s["slides"]]
            windows = []                            # (first slide, text, [(slide, start, end) offsets])
            for i in range(len(slides)):
                parts, pos, text = [], 0, []
                for j in range(i, min(len(slides), i + SPAN)):
                    if not slides[j]:
                        continue
                    parts.append((j, pos, pos + len(slides[j])))
                    text.append(slides[j])
                    pos += len(slides[j]) + 1
                if parts:
                    windows.append((i, " ".join(text), parts))
            self.songs[s["song_id"]] = {"title": s["title"], "n": len(slides), "slides": slides, "windows": windows}

    def hits(self, song_id, heard):
        """Places in one song where the fragment fits: {slide: (score, fraction through that slide)}."""
        out = {}
        if len(heard) < MIN_CHARS or len(heard.split()) < MIN_WORDS:
            return out
        for _, text, parts in self.songs[song_id]["windows"]:
            a = fuzz.partial_ratio_alignment(heard, text)
            if not a or a.score < needed(heard):
                continue
            end = a.dest_end if len(heard) <= len(text) else len(text)
            for slide, s0, s1 in parts:
                if s0 <= end - 1 < s1 + 1:
                    frac = (end - s0) / max(1, s1 - s0)
                    if a.score > out.get(slide, (0, 0))[0]:
                        out[slide] = (a.score, min(1.0, frac))
                    break
        return out

    def best_song(self, heard):
        """(song_id, score, margin) of the song whose lyrics fit the heard text best."""
        scores = {sid: max((h[0] for h in self.hits(sid, heard).values()), default=0.0) for sid in self.songs}
        ranked = sorted(scores.items(), key=lambda kv: -kv[1])
        if not ranked or ranked[0][1] == 0:
            return None, 0.0, 0.0
        second = ranked[1][1] if len(ranked) > 1 else 0.0
        return ranked[0][0], ranked[0][1], ranked[0][1] - second

    def prompt(self, song_id, slide, chars=200):
        """Words the singer is about to sing, to help the speech model (Whisper's initial prompt)."""
        s = self.songs[song_id]
        start = max(0, slide or 0)
        return " ".join(s["slides"][start:start + 3])[:chars]


class LyricTracker:
    """Feed it the text of each listening window; it reports song and slide.

    Position is tracked as a probability over the slides of the song (a hidden
    Markov model). Each window the belief first moves the way songs move (most
    likely stay, then step forward, rarely jump), then every slide is weighed
    by how well the heard fragment fits it. One noisy window therefore cannot
    move the slide far, a repeated chorus resolves to the copy nearest ahead,
    and a real jump (the band goes back to verse 1) wins after a couple of
    windows agree.
    """

    STAY, STEP, SKIP, JUMP = 0.65, 0.25, 0.05, 0.03   # per window (1 s), tuned on real recordings
    SHOW = 0.55                                         # belief needed to change the slide
    NO_FIT = 0.03                                       # weight of a slide the fragment does not fit

    def __init__(self, index, expected=None):
        self.index = index
        self.expected = expected       # song the playlist expects next (easier to name)
        self.song = None
        self.slide = None
        self.belief = None
        self.votes = {}                # song_id -> windows in a row that pointed at it
        self.misses = 0                # windows in a row with nothing from the current song
        self.stats = {}                # last window's evidence, logged as training data

    def prompt(self):
        return self.index.prompt(self.song, self.slide) if self.song else None

    def place(self, song_id, slide):
        """The operator moved the slides: believe them."""
        if song_id not in self.index.songs:
            return
        if song_id != self.song:
            self._start(song_id)
        n = len(self.belief)
        if 0 <= slide < n:
            self.belief = np.full(n, 0.02 / n)
            self.belief[slide] += 0.98
            self.slide, self.misses = slide, 0

    def _start(self, sid):
        n = self.index.songs[sid]["n"]
        self.song, self.slide, self.votes, self.misses = sid, None, {}, 0
        # Usually the song was just started; sometimes we join it halfway.
        prior = 0.5 * np.exp(-np.arange(n) / 3.0) / np.exp(-np.arange(n) / 3.0).sum() + 0.5 / n
        self.belief = prior / prior.sum()
        texts = self.index.songs[sid]["slides"]
        self.group = np.array([texts.index(t) for t in texts])   # identical slides share a group

    def _predict(self):
        b, n = self.belief, len(self.belief)
        out = b * self.STAY
        out[1:] += b[:-1] * self.STEP
        out[2:] += b[:-2] * self.SKIP
        out[-1] += b[-1] * (self.STEP + self.SKIP) + (b[-2] * self.SKIP if n > 1 else 0)   # the end stays the end
        out += self.JUMP / n
        self.belief = out / out.sum()

    def update(self, heard):
        """Returns None, or {"song", "slide", "score", "why"} when the slide should change."""
        heard = norm(heard)
        if not heard:
            return None
        sid, score, margin = self.index.best_song(heard)

        if self.song is None or (sid and sid != self.song and self.misses >= 3):
            # Naming the song: one very clear window, or two agreeing ones.
            if not sid or score < SONG_OK or (margin < SONG_MARGIN and sid != self.expected):
                self.votes = {}
                return None
            self.votes = {sid: self.votes.get(sid, 0) + 1}
            if score < SONG_SURE and self.votes[sid] < 2 and sid != self.expected:
                return None
            self._start(sid)

        hits = self.index.hits(self.song, heard)
        self.stats = {"hits": len(hits), "fit": round(max((h[0] for h in hits.values()), default=0.0), 1),
                      "song_score": round(score, 1), "song_margin": round(margin, 1)}
        if not hits:
            self.misses += 1
            return None
        self.misses = 0
        self._predict()
        n = len(self.belief)
        fit = np.full(n, self.NO_FIT)
        for slide, (sc, frac) in hits.items():
            w = np.exp((sc - 100) / 12.0)                # 100 -> 1, 88 -> 0.37, 76 -> 0.14
            if frac >= ADVANCE_AT and slide + 1 < n and (self.slide is None or slide >= self.slide - 1):
                fit[slide + 1] = max(fit[slide + 1], w)  # this slide is finished: the next one is due
                w *= 0.5
            fit[slide] = max(fit[slide], w)
        self.belief = self.belief * fit
        self.belief /= self.belief.sum()

        # Slides with the same words are the same slide to the audience: decide on
        # the group, then pick the copy the belief favours (nearest ahead on a tie).
        mass = np.bincount(self.group, weights=self.belief, minlength=len(self.belief))
        g = int(np.argmax(mass))
        top2 = np.sort(mass)[-2:]
        self.stats.update(conf=round(float(mass[g]), 3), margin=round(float(top2[-1] - top2[0]) if len(mass) > 1 else 1.0, 3))
        if mass[g] < self.SHOW:
            return None
        members = np.flatnonzero(self.group == g)
        cur = self.slide if self.slide is not None else -1
        best = int(max(members, key=lambda i: (round(self.belief[i], 3), -abs(i - cur - 1))))
        if best == self.slide or (self.slide is not None and self.group[self.slide] == g):
            return None
        why = "previous slide finished" if best - 1 in hits and hits[best - 1][1] >= ADVANCE_AT and best not in hits \
            else "heard a line of this slide"
        sc = hits.get(best, hits.get(best - 1, (0, 0)))[0]
        self.slide = best
        return {"song": self.song, "slide": best, "score": round(sc), "why": why, "belief": round(float(self.belief[best]), 2)}
