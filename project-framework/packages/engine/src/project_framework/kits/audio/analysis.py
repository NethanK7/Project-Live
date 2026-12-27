"""Song analysis for the lighting timeline: beats, energy, a waveform, and sections.

    analyse(y, sr) -> {
        "duration": seconds, "bpm": float, "beats": [seconds...], "downbeats": [seconds...],
        "energy": [0..1 every ENERGY_STEP seconds], "wave": [0..1 peaks, WAVE_BINS of them],
        "sections": [{"start", "end", "kind", "energy"}],   kind: intro verse build drop breakdown outro
    }

Sections come from where the music changes (structure segmentation on timbre and harmony,
snapped to bars), then are named by their energy and where they sit: a quiet opening is the intro,
the loudest parts are drops (choruses), a section that climbs into a drop is a build, a quiet part
after a drop is a breakdown, a quiet ending is the outro. When the song's lyric slides were timed
(Teach), their section names are used instead: they are what the band calls them.
"""
import numpy as np
import librosa

ENERGY_STEP = 0.25          # seconds between energy values
WAVE_BINS = 800


def _norm(x):
    x = np.asarray(x, dtype=float)
    lo, hi = np.percentile(x, 5), np.percentile(x, 99)
    return np.clip((x - lo) / (hi - lo + 1e-9), 0, 1)


def analyse(y, sr):
    y = np.asarray(y, dtype=np.float32)
    duration = len(y) / sr
    hop = 512
    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset, sr=sr, hop_length=hop)
    bpm = float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 120.0
    beats = librosa.frames_to_time(beat_frames, sr=sr, hop_length=hop)
    if len(beats) < 4:                                   # no clear beat: a steady grid at the tempo
        bpm = bpm if 40 <= bpm <= 240 else 120.0
        beats = np.arange(0, duration, 60 / bpm)
    beats = full_grid(beats, duration)
    downbeats = beats[::4]

    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    t_rms = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
    grid = np.arange(0, duration, ENERGY_STEP)
    energy = _norm(np.interp(grid, t_rms, rms)) if len(grid) else np.zeros(0)
    energy = np.convolve(energy, np.ones(5) / 5, mode="same") if len(energy) > 5 else energy

    n = len(y)
    bins = min(WAVE_BINS, max(1, n // 64))
    edges = np.linspace(0, n, bins + 1).astype(int)
    wave = np.array([np.abs(y[a:b]).max() if b > a else 0 for a, b in zip(edges[:-1], edges[1:], strict=True)])
    wave = wave / (wave.max() + 1e-9)

    bounds = _boundaries(y, sr, duration, downbeats)
    sections = name_sections(bounds, grid, energy, duration)
    r = lambda xs, d=3: [round(float(x), d) for x in xs]
    return {"duration": round(duration, 3), "bpm": round(bpm, 2), "beats": r(beats), "downbeats": r(downbeats),
            "energy": r(energy, 3), "wave": r(wave, 3), "sections": sections}


def full_grid(beats, duration):
    """The beat grid over the whole song: where the tracker lost the beat (a quiet intro, a wall of
    sound), carry on at the usual spacing, so bars and effects never stop."""
    beats = np.asarray(beats, dtype=float)
    step = float(np.median(np.diff(beats)))
    out = list(np.arange(beats[0] - step, 0, -step)[::-1]) if beats[0] > step else []
    for a, b in zip(beats[:-1], beats[1:], strict=True):
        out.append(a)
        k = int(round((b - a) / step))
        if k > 1:                                        # a gap of k beats: fill it evenly
            out += list(a + (b - a) * np.arange(1, k) / k)
    out.append(beats[-1])
    out += list(np.arange(beats[-1] + step, duration, step))
    return np.array(out)


def _boundaries(y, sr, duration, downbeats):
    """Where the music changes, on bar lines: novelty in a bar-by-bar self-similarity matrix (timbre
    and harmony), plus jumps in loudness; long stretches with no clear change are cut into 8-bar
    phrases, the usual length of a section."""
    bars = [float(b) for b in downbeats if b < duration - 1.0]
    if len(bars) < 8:
        return [0.0, duration]
    hop = 512
    frames = librosa.time_to_frames(bars, sr=sr, hop_length=hop)
    feats = np.vstack([librosa.feature.mfcc(y=y, sr=sr, hop_length=hop, n_mfcc=13),
                       librosa.feature.chroma_stft(y=y, sr=sr, hop_length=hop),
                       librosa.feature.rms(y=y, hop_length=hop) * 20])
    per_bar = librosa.util.sync(feats, frames, aggregate=np.mean)[:, :len(bars)]
    z = (per_bar - per_bar.mean(axis=1, keepdims=True)) / (per_bar.std(axis=1, keepdims=True) + 1e-9)
    z = z / (np.linalg.norm(z, axis=0, keepdims=True) + 1e-9)
    ssm = z.T @ z                                        # bar-to-bar similarity
    n, w = ssm.shape[0], 4                               # compare the 4 bars before with the 4 after
    nov = np.zeros(n)
    for i in range(w, n - w + 1):
        before, after = ssm[i - w:i, i - w:i], ssm[i:i + w, i:i + w]
        across = ssm[i - w:i, i:i + w]
        nov[i] = before.mean() + after.mean() - 2 * across.mean()
    rms = librosa.util.sync(librosa.feature.rms(y=y, hop_length=hop), frames, aggregate=np.mean)[0][:n]
    loud = _norm(rms)
    jump = np.abs(np.diff(np.convolve(loud, np.ones(2) / 2, mode="same"), prepend=loud[0]))
    score = _norm(nov) + 0.7 * _norm(jump)
    picks = []                                           # strongest changes first, at least 4 bars apart
    for i in np.argsort(-score):
        if score[i] < 0.35 or i < 4 or i > n - 4:
            continue
        if all(abs(i - k) >= 4 for k in picks):
            picks.append(int(i))
        if len(picks) >= max(2, int(duration // 14)):
            break
    cuts = sorted({0, *picks, n})
    out = [cuts[0]]
    for a, b in zip(cuts[:-1], cuts[1:], strict=True):  # no clear change for 16+ bars: phrases of 8
        k = a + 8
        while b - k >= 4 and b - a >= 16:
            out.append(k)
            k += 8
        out.append(b)
    times = [0.0] + [bars[i] for i in sorted(set(out)) if 0 < i < n] + [duration]
    return times


def name_sections(bounds, grid, energy, duration):
    secs = []
    for a, b in zip(bounds[:-1], bounds[1:], strict=True):
        m = (grid >= a) & (grid < b)
        secs.append({"start": round(a, 3), "end": round(b, 3), "energy": round(float(energy[m].mean()) if m.any() else 0.0, 3)})
    if not secs:
        return [{"start": 0.0, "end": round(duration, 3), "kind": "verse", "energy": 0.5}]
    levels = [s["energy"] for s in secs]
    hi = np.percentile(levels, 70) if len(levels) > 2 else max(levels)
    lo = np.percentile(levels, 30) if len(levels) > 2 else min(levels)
    for i, s in enumerate(secs):
        e = s["energy"]
        if e >= hi and e > 0.35:
            s["kind"] = "drop"
        elif i == 0 and e <= max(lo, 0.5):
            s["kind"] = "intro"
        elif i == len(secs) - 1 and e <= max(lo, 0.5):
            s["kind"] = "outro"
        else:
            s["kind"] = "verse"
    for i, s in enumerate(secs):                         # climbing into a drop: a build; quiet after one: a breakdown
        if s["kind"] == "verse" and i + 1 < len(secs) and secs[i + 1]["kind"] == "drop" and s["energy"] < secs[i + 1]["energy"]:
            s["kind"] = "build"
        elif s["kind"] == "verse" and i > 0 and secs[i - 1]["kind"] == "drop" and s["energy"] <= lo:
            s["kind"] = "breakdown"
    return secs


def sections_from_cues(cues, slides, duration, energy, grid):
    """Sections from a taught song: each slide cue time + the slide's section name ("Chorus" -> drop)."""
    marks = []
    for c in sorted(cues, key=lambda c: c["t"]):
        name = slides[c["slide"]]["section"] if c["slide"] < len(slides) else ""
        if not marks or marks[-1][1] != name:
            marks.append((float(c["t"]), name))
    if not marks:
        return None
    if marks[0][0] > 4.0:
        marks.insert(0, (0.0, "Intro"))
    kind_of = lambda n: ("drop" if "chorus" in n and not n.startswith("pre") else "build" if n.startswith("pre")
                         else "breakdown" if "bridge" in n else "intro" if "intro" in n else "outro" if "outro" in n or "ending" in n or "tag" in n else "verse")
    secs = []
    for i, (t, name) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else duration
        m = (grid >= t) & (grid < end)
        secs.append({"start": round(t, 3), "end": round(end, 3), "kind": kind_of(name.lower()), "name": name,
                     "energy": round(float(energy[m].mean()) if m.any() else 0.5, 3)})
    return secs
