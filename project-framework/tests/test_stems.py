"""The audio kit's stems on a synthetic band where every hit is known: kick on each beat, snare on 2
and 4, hats on the eighths, a guitar strum every two beats (off the beat), a bass line and a voice."""
import time

import numpy as np
import pytest
from project_framework.kits.audio.live import LiveStems
from project_framework.kits.audio.stems import stems

SR = 22050
def make_band(seconds=16, bpm=120, seed=0):
    rng = np.random.default_rng(seed)
    n = int(seconds * SR); t = np.arange(n) / SR; y = np.zeros(n); beat = 60 / bpm
    truth = {"kick": [], "snare": [], "hats": [], "guitar": []}
    def put(at, sig):
        i = int(at * SR); j = min(n, i + len(sig)); y[i:j] += sig[:j - i]
    for k, b in enumerate(np.arange(0, seconds - 0.5, beat)):
        m = int(0.15 * SR); tt = np.arange(m) / SR
        put(b, 0.8 * np.sin(2 * np.pi * (50 + 60 * np.exp(-tt * 40)) * tt) * np.exp(-tt * 25)); truth["kick"].append(b)
        if k % 2 == 1:
            m2 = int(0.12 * SR); put(b, 0.5 * rng.standard_normal(m2) * np.exp(-np.arange(m2) / SR * 30)); truth["snare"].append(b)
        for h in (b, b + beat / 2):
            m3 = int(0.03 * SR); hp = rng.standard_normal(m3); hp = np.diff(hp, prepend=0); put(h, 0.15 * hp * np.exp(-np.arange(m3) / SR * 120)); truth["hats"].append(h)
        if k % 2 == 0:                               # a guitar strum every two beats, offset off the beat
            at = b + beat * 0.5; m4 = int(0.9 * SR); tt = np.arange(m4) / SR
            chord = sum(np.sin(2 * np.pi * f * tt) for f in (196, 247, 294, 392, 494))
            put(at, 0.12 * chord * np.exp(-tt * 3) * np.minimum(1, tt * 200)); truth["guitar"].append(at)
    y += 0.25 * np.sin(2 * np.pi * 55 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * t / (beat * 4)))       # bass
    mel = 330 * 2 ** (np.floor(t / (beat * 2)) % 5 / 12); y += 0.06 * np.sin(2 * np.pi * np.cumsum(mel) / SR) * (np.sin(2 * np.pi * 5 * t) * 0.1 + 0.9)  # voice
    return y.astype(np.float32), truth
def count(found, truth, tol=0.07):
    found = list(found); hit = sum(any(abs(f - x) <= tol for f in found) for x in truth)
    extra = sum(not any(abs(f - x) <= tol for x in truth) for f in found)
    return hit / len(truth), extra / len(truth)


@pytest.mark.parametrize("seed,bpm", [(0, 120), (1, 92), (2, 140)])
def test_offline_stems_find_each_part(seed, bpm):
    y, truth = make_band(seed=seed, bpm=bpm)
    s = stems(y, SR)
    for part, need in (("kick", 0.9), ("snare", 0.9), ("hats", 0.95), ("guitar", 0.7)):
        found, extra = count(s[part]["hits"], truth[part])
        assert found >= need and extra <= 0.25, (part, found, extra)
    assert set(s) == {"kick", "snare", "hats", "bass", "guitar", "vocals"} and len(s["bass"]["level"]) == 64


@pytest.mark.parametrize("seed,bpm", [(0, 120), (1, 92), (2, 140)])
def test_live_stems_hear_each_part_as_it_happens(seed, bpm):
    y, truth = make_band(seed=seed, bpm=bpm)
    det, heard = LiveStems(SR), {k: [] for k in truth}
    t0 = time.perf_counter()
    for i in range(0, len(y), 2048):                     # the listener's ~93 ms blocks
        hits, levels = det.feed(y[i:i + 2048])
        for h in hits & set(heard):
            heard[h].append(det.t)
    assert time.perf_counter() - t0 < len(y) / SR * 0.1   # far faster than real time
    for part, need, most in (("kick", 0.95, 0.3), ("snare", 0.8, 0.4), ("hats", 0.95, 0.1), ("guitar", 0.9, 0.6)):
        found, extra = count(heard[part], truth[part], tol=0.12)
        assert found >= need and extra <= most, (part, found, extra)
    assert all(0 <= v <= 1.5 for v in levels.values())
