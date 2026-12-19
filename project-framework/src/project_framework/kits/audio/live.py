"""Live stems: from the band's audio, block by block, the hits and levels of each part.

    det = LiveStems(sr=22050)
    for block in audio:                   # any block size; ~50-100 ms is typical
        hits, levels = det.feed(block)    # hits: {"kick", "snare", ...} that landed in this block
                                          # levels: {"kick": 0..1, ...} (each normalised to its own recent peak)
    det.eq                                # 8 bands, 40 Hz to 11 kHz (low to high), 0..1: the band as an EQ

Each block is cut into short frames (23 ms). For every part a frequency band is watched for sudden
rises (spectral flux) against an adaptive threshold, with a short refractory time so one hit fires
once. There is no time to separate the parts live, so they are told apart by texture as well as
pitch: a snare is noise with body (a flat spectrum, rising in the mids as much as the highs); a
guitar strum or a sung note is a rise at spectral peaks (its notes), not with the kick or snare. Levels follow loudness in each band with fast
attack and slow release, normalised by a slowly falling peak, so they work at any volume.
"""
import numpy as np

FRAME = 512                               # 23 ms at 22.05 kHz: drums
LONG = 2048                               # 93 ms: fine enough in pitch to see a chord's notes
PARTS = {                                 # band (Hz), refractory (s), threshold (standard deviations above the mean)
    "kick": ((35, 150), 0.12, 2.0), "snare": ((400, 1500), 0.10, 2.0), "hats": ((6000, 11000), 0.06, 2.0),
    "bass": ((40, 220), 0.18, 2.4), "guitar": ((180, 1200), 0.15, 1.8), "vocals": ((300, 3400), 0.30, 2.2),
}
NOISE = 0.30                              # band flatness above this is noise: a drum
EQ_EDGES = np.geomspace(40, 11000, 9)     # 8 bands, a little over an octave each


def flatness(x):
    x = x + 1e-9
    return float(np.exp(np.log(x).mean()) / x.mean())


class LiveStems:
    def __init__(self, sr=22050):
        self.sr = sr
        self.win, self.lwin = np.hanning(FRAME), np.hanning(LONG)
        freqs = np.fft.rfftfreq(FRAME, 1 / sr)
        self.masks = {k: (freqs >= lo) & (freqs < hi) for k, ((lo, hi), _, _) in PARTS.items()}
        lfreqs = np.fft.rfftfreq(LONG, 1 / sr)
        self.lmasks = {k: (lfreqs >= PARTS[k][0][0]) & (lfreqs < PARTS[k][0][1]) for k in ("guitar", "vocals")}
        self.hist = np.zeros(LONG, dtype=np.float32)
        self.prev = self.lprev = None
        self.buf = np.zeros(0, dtype=np.float32)
        self.t = 0.0                                     # seconds of audio seen
        self.mean = {k: 0.0 for k in PARTS}
        self.var = {k: 1e-6 for k in PARTS}
        self.last = {k: -9.0 for k in PARTS}
        self.level = {k: 0.0 for k in PARTS}
        self.peak = {k: 1e-6 for k in PARTS}
        self.eq_bin = np.clip(np.searchsorted(EQ_EDGES, freqs) - 1, -1, 8)   # each FFT bin's EQ band (-1/8: outside)
        self.eq_bin[(freqs < EQ_EDGES[0]) | (freqs >= EQ_EDGES[-1])] = 8
        self.eq_n = np.maximum(1, np.bincount(self.eq_bin, minlength=9)[:8])
        self.eq = [0.0] * 8
        self.eq_peak = np.full(8, 1e-6)

    def feed(self, block):
        self.buf = np.concatenate([self.buf, np.asarray(block, dtype=np.float32).ravel()])
        hits = set()
        while len(self.buf) >= FRAME:
            frame, self.buf = self.buf[:FRAME], self.buf[FRAME // 2:]
            self.t += FRAME / 2 / self.sr
            self.hist = np.concatenate([self.hist[FRAME // 2:], frame[:FRAME // 2]])
            spec = np.abs(np.fft.rfft(frame * self.win))
            mag = np.log1p(spec * 10)
            if self.prev is None:
                self.prev = mag
                continue
            bands = np.bincount(self.eq_bin, weights=mag, minlength=9)[:8] / self.eq_n
            self.eq_peak = np.maximum(bands, self.eq_peak * 0.9995)
            ceiling = np.maximum(self.eq_peak, 0.25 * self.eq_peak.max())  # a silent band stays dark, not self-normalised to full
            for i, target in enumerate(bands / (ceiling + 1e-9)):         # fast up, slower down, like a meter
                self.eq[i] += (target - self.eq[i]) * (0.6 if target > self.eq[i] else 0.15)
            rise = np.maximum(0.0, mag - self.prev)
            self.prev = mag
            now = set()
            flux = {k: float(rise[m].mean()) for k, m in self.masks.items()}
            # tonal parts, on the long window: only the rise at spectral peaks (the notes), not the noise between
            lmag = np.log1p(np.abs(np.fft.rfft(self.hist * self.lwin)) * 10)
            lrise = np.maximum(0.0, lmag - (self.lprev if self.lprev is not None else lmag))
            self.lprev = lmag
            peaks = (lmag > np.roll(lmag, 1)) & (lmag > np.roll(lmag, -1)) & (lmag > np.median(lmag) + 0.5)
            notes = {}
            for k, lm in self.lmasks.items():
                pm = lm & peaks
                flux[k] = float(lrise[pm].sum() / max(1, lm.sum()))
                notes[k] = int((lrise[pm] > 0.3).sum())          # how many notes started together
            for k, ((_, _), refractory, z) in PARTS.items():
                m = self.masks[k]
                f = flux[k]
                over = f > self.mean[k] + z * self.var[k] ** 0.5 and f > 0.02 and self.t - self.last[k] >= refractory
                if over and k == "snare":            # noise with body: hats are noise too, but mostly top end
                    over = flatness(spec[m]) > NOISE and f > 0.8 * flux["hats"]
                elif over and k == "guitar":             # a chord: several notes at once, not the kick or snare
                    over = notes[k] >= 3 and not (now & {"kick", "snare"})
                elif over and k == "vocals":             # one new note (a sung phrase), not a chord or a drum
                    over = 1 <= notes[k] <= 2 and not (now & {"kick", "snare"})
                if over:
                    now.add(k)
                    self.last[k] = self.t
                a = 0.02                                 # slow running statistics (about 1 s)
                self.mean[k] += a * (f - self.mean[k])
                self.var[k] += a * ((f - self.mean[k]) ** 2 - self.var[k])
                e = float(mag[m].mean())
                self.peak[k] = max(e, self.peak[k] * 0.9995)
                target = e / (self.peak[k] + 1e-9)
                self.level[k] += (target - self.level[k]) * (0.5 if target > self.level[k] else 0.05)
            hits |= now
        return hits, dict(self.level)
