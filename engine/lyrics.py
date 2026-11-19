"""Lyric recognition: find the song and the slide from the words being sung.

Transcriber  - a pretrained speech model (Whisper) turns a few seconds of
               audio into text
LyricIndex   - compares that text with the lyrics of the candidate songs
LyricTracker - keeps the decision steady from one window to the next:
               which song, which slide, and when to move on

No recording of the song is needed: typed lyrics are enough.
"""
import re

import numpy as np
from rapidfuzz import fuzz

LINE_MIN_CHARS = 10          # shorter lines are too easy to match by accident
LINE_OK = 80                 # a lyric line counts as "heard" at this score (0..100)
SONG_OK = 86                 # ... and this is needed to name the song
SONG_MARGIN = 8              # lead required over the best line of any other song
JUNK = {"thank you", "thanks for watching", "music", "you", "bye", "so", "oh", "applause"}
MODELS = ("tiny.en", "base.en", "small.en")


def norm(text):
    """Lower-case words only, so punctuation and case never matter."""
    return " ".join(re.findall(r"[a-z0-9']+", text.lower().replace("’", "'")))


class Transcriber:
    """Speech to text with faster-whisper. Downloads the model on first use."""

    def __init__(self, model="base.en"):
        from faster_whisper import WhisperModel
        self.model = WhisperModel(model, device="cpu", compute_type="int8")

    def text(self, y16k):
        segments, _ = self.model.transcribe(
            np.asarray(y16k, dtype=np.float32), language="en", beam_size=1, temperature=0.0,
            condition_on_previous_text=False, without_timestamps=True, vad_filter=False)
        parts = [s.text for s in segments
                 if s.no_speech_prob < 0.7 and s.avg_logprob > -1.3 and s.compression_ratio < 2.4]
        text = norm(re.sub(r"[\[(♪].*?[\])♪]", " ", " ".join(parts)))
        return "" if text in JUNK else text


class LyricIndex:
    """The lyrics of the candidate songs, ready to be matched.

    songs = [{"song_id": ..., "title": ..., "slides": [text, ...]}]
    """

    def __init__(self, songs):
        self.songs = {}
        for s in songs:
            lines = []                                  # (slide, is_last_line_of_slide, text)
            for i, slide in enumerate(s["slides"]):
                parts = [p for p in (norm(l) for l in slide.splitlines()) if p]
                for j, p in enumerate(parts):
                    lines.append((i, j == len(parts) - 1, p))
            self.songs[s["song_id"]] = {"title": s["title"], "n": len(s["slides"]), "lines": lines}

    def hits(self, song_id, heard):
        """Lyric lines of one song found in the heard text:
        [(end_pos, score, slide, is_last, complete)]."""
        out = []
        if len(heard) < LINE_MIN_CHARS:
            return out
        for slide, last, line in self.songs[song_id]["lines"]:
            if len(line) < LINE_MIN_CHARS:
                continue
            a = fuzz.partial_ratio_alignment(line, heard)
            cover = (a.src_end - a.src_start) / len(line) if a else 0
            if a and a.score >= LINE_OK and cover >= 0.8:
                complete = a.score >= 88 and a.src_end >= len(line) - 2   # sung right to its end
                out.append((a.dest_end, a.score, slide, last, complete))
        return out

    def best_song(self, heard):
        """(song_id, score, margin) of the song whose lyrics fit the heard text best."""
        scores = {sid: max((x[1] for x in self.hits(sid, heard)), default=0.0) for sid in self.songs}
        ranked = sorted(scores.items(), key=lambda kv: -kv[1])
        if not ranked or ranked[0][1] == 0:
            return None, 0.0, 0.0
        second = ranked[1][1] if len(ranked) > 1 else 0.0
        return ranked[0][0], ranked[0][1], ranked[0][1] - second


class LyricTracker:
    """Feed it the text of each listening window; it reports song and slide."""

    def __init__(self, index, expected=None):
        self.index = index
        self.expected = expected       # song the setlist expects next (easier to name)
        self.song = None
        self.slide = None
        self.votes = {}                # song_id -> windows that pointed at it
        self.misses = 0                # windows in a row with nothing from the current song
        self.back = (None, 0)          # (slide, windows in a row) for a jump backwards

    def update(self, heard):
        """Returns None, or {"song", "slide", "score", "why"} when the slide should change."""
        heard = norm(heard)
        if not heard:
            return None
        sid, score, margin = self.index.best_song(heard)

        if self.song is None or (sid and sid != self.song and self.misses >= 3):
            # Naming the song: one very clear window, or two reasonable ones.
            if not sid or score < SONG_OK or margin < SONG_MARGIN:
                return None
            self.votes[sid] = self.votes.get(sid, 0) + 1
            if score < 93 and self.votes[sid] < 2 and sid != self.expected:
                return None
            self.song, self.slide, self.votes, self.misses = sid, None, {}, 0

        hits = self.index.hits(self.song, heard)
        if not hits:
            self.misses += 1
            return None
        self.misses = 0
        # The line heard most recently wins. If the same words are on several
        # slides (a repeated chorus), prefer the one nearest ahead of where we are.
        latest = max(h[0] for h in hits)
        recent = [h for h in hits if h[0] >= latest - 6]
        cur = self.slide if self.slide is not None else -1

        def order(h):
            ahead = h[2] - cur
            return (0 if 0 <= ahead <= 1 else 1 if ahead > 1 else 2, abs(ahead), -h[1])

        end, sc, slide, last, complete = min(recent, key=order)
        if slide < cur:
            # Windows overlap, so old words are heard twice. Going back (a repeated
            # chorus) needs the line in the newest part of the window, twice in a row.
            if end < 0.6 * len(heard):
                return None
            n = self.back[1] + 1 if self.back[0] == slide else 1
            self.back = (slide, n)
            if n < 2:
                return None
        self.back = (None, 0)
        why = "heard a line of this slide"
        # The last line of a slide was sung to its end: the next slide is due.
        if last and complete and end >= len(heard) - 4 and slide + 1 < self.index.songs[self.song]["n"]:
            slide, why = slide + 1, "previous slide finished"
        if slide == self.slide:
            return None
        self.slide = slide
        return {"song": self.song, "slide": slide, "score": round(sc), "why": why}
