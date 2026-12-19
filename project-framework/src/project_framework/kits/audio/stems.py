"""Stems from a recording: what the drums, the bass, the guitars / keys and the voice are doing.

    stems(y, sr) -> {name: {"level": [0..1 every STEP s], "hits": [seconds...]}}
    eq(y, sr)    -> [[8 bands, 0..99], ...] every STEP s: the song as an EQ, 40 Hz to 11 kHz
    names: kick, snare, hats, bass, guitar, vocals

No AI model, so it runs anywhere: harmonic / percussive separation splits the hits (drums) from the
held notes (everything else); frequency bands split the drums into kick, snare and hats and take
the bass from the bottom of the harmonic part; a "repeating background" filter (REPET-SIM: the
backing repeats, the voice does not) separates the vocals from the guitars and keys. It is an
approximation, good for lighting: it says when the kick lands and when the guitar comes in, not a
clean multitrack.
"""
import numpy as np
import librosa

STEP = 0.25                               # seconds between level values
N_FFT, HOP = 2048, 512

BANDS = {   # (source, low Hz, high Hz, onset threshold); tuned on a synthetic band (tests/test_stems.py)
    "kick": ("perc", 30, 150, 0.35), "snare": ("perc", 400, 1500, 0.45), "hats": ("perc", 6000, 16000, 0.25),
    "bass": ("harm", 30, 220, 0.4), "guitar": ("harm", 180, 1200, 0.3), "vocals": ("fore", 300, 3400, 0.4),
}


def _norm(x):
    hi = np.percentile(x, 98) if len(x) else 1.0
    return np.clip(x / (hi + 1e-9), 0, 1)


def eq(y, sr):
    y = np.asarray(y, dtype=np.float32)
    S = np.log1p(np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=HOP)) * 10)
    freqs = librosa.fft_frequencies(sr=sr, n_fft=N_FFT)
    times = librosa.frames_to_time(np.arange(S.shape[1]), sr=sr, hop_length=HOP)
    grid = np.arange(0, len(y) / sr, STEP)
    edges = np.geomspace(40, 11000, 9)
    rows = [_norm(np.interp(grid, times, S[(freqs >= lo) & (freqs < hi)].mean(axis=0))) for lo, hi in zip(edges, edges[1:], strict=False)]
    return np.round(np.stack(rows, axis=1) * 99).astype(int).tolist()


def stems(y, sr):
    y = np.asarray(y, dtype=np.float32)
    S = librosa.stft(y, n_fft=N_FFT, hop_length=HOP)
    H, P = librosa.decompose.hpss(S, margin=2.0)
    Hm = np.abs(H)
    # REPET-SIM: the median of each frame's most similar frames is the repeating backing
    width = int(librosa.time_to_frames(2.0, sr=sr, hop_length=HOP))
    back = np.minimum(Hm, librosa.decompose.nn_filter(Hm, aggregate=np.median, metric="cosine", width=max(3, width)))
    fore_mask = librosa.util.softmask(Hm - back, 2 * back, power=2)
    parts = {"perc": np.abs(P), "harm": Hm, "back": back, "fore": fore_mask * Hm}
    freqs = librosa.fft_frequencies(sr=sr, n_fft=N_FFT)
    times = librosa.frames_to_time(np.arange(S.shape[1]), sr=sr, hop_length=HOP)
    grid = np.arange(0, len(y) / sr, STEP)
    out = {}
    for name, (src, lo, hi, delta) in BANDS.items():
        band = parts[src][(freqs >= lo) & (freqs < hi)]
        energy = np.sqrt((band ** 2).mean(axis=0))
        level = _norm(np.interp(grid, times, energy))
        flux = np.maximum(0, np.diff(np.log1p(band * 10), axis=1, prepend=np.log1p(band[:, :1] * 10))).sum(axis=0)
        onsets = librosa.onset.onset_detect(onset_envelope=flux, sr=sr, hop_length=HOP, units="time",
                                            delta=delta, wait=int(0.1 * sr / HOP))
        loud = np.interp(onsets, times, energy) > np.percentile(energy, 10)   # ignore hits in near-silence
        out[name] = {"level": [round(float(v), 3) for v in level], "hits": [round(float(t), 3) for t in np.asarray(onsets)[loud]]}
    return out
