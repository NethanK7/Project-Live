"""Generate synthetic test songs and live-style query variants.

This lets Milestone 1 run before any real recordings exist. Each "song"
has a distinct verse/chorus chord structure and melody. Queries are
re-synthesised (different timbre, so never the identical signal) with
transposition, tempo change and noise, mimicking how a band deviates
from the reference recording.

These results are a smoke test only. Real validation needs live-band
recordings, as set out in the proposal's evaluation plan.
"""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]   # the repository
LAB = ROOT / "lab"                           # test audio, results, datasets
SR = 22050

QUAL = {"maj": [0, 4, 7], "min": [0, 3, 7]}
SONGS = {
    "song_a": {"verse": [(0, "maj", 4), (7, "maj", 4), (9, "min", 4), (5, "maj", 4)],
               "chorus": [(5, "maj", 4), (0, "maj", 4), (7, "maj", 4), (9, "min", 4)], "seed": 1},
    "song_b": {"verse": [(2, "min", 2), (7, "maj", 2), (0, "maj", 4)],
               "chorus": [(9, "min", 4), (2, "min", 4), (7, "maj", 4), (0, "maj", 4)], "seed": 2},
    "song_c": {"verse": [(9, "min", 4), (5, "maj", 4), (0, "maj", 4), (7, "maj", 2), (4, "maj", 2)],
               "chorus": [(5, "maj", 2), (7, "maj", 2), (9, "min", 4)], "seed": 3},
    "song_d": {"verse": [(4, "min", 2), (0, "maj", 2), (2, "maj", 2), (11, "min", 2)],
               "chorus": [(9, "min", 4), (11, "maj", 4), (4, "min", 4), (4, "min", 4)], "seed": 4},
    "song_e": {"verse": [(5, "maj", 4), (5, "min", 4), (0, "maj", 4), (10, "maj", 4)],
               "chorus": [(3, "maj", 2), (10, "maj", 2), (5, "maj", 4), (0, "maj", 4)], "seed": 5},
}
STRUCTURE = ["verse", "verse", "chorus", "chorus", "verse", "chorus", "chorus"]


def tone(freq, dur, amp, harmonics):
    t = np.arange(int(dur * SR)) / SR
    env = np.exp(-3.0 * t / max(dur, 1e-3)) * np.minimum(1.0, t * 80)
    sig = sum(w * np.sin(2 * np.pi * freq * (h + 1) * t) for h, w in enumerate(harmonics))
    return amp * env * sig


def midi_hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def render(spec, transpose=0, tempo=1.0, harmonics=(1.0, 0.5, 0.25), noise_snr_db=None):
    beat = 60.0 / (100.0 * tempo)
    rng = np.random.default_rng(spec["seed"])
    total_beats = sum(d for sec in STRUCTURE for (_, _, d) in spec[sec])
    out = np.zeros(int((total_beats * beat + 2) * SR))
    pos, sections, t_sec = 0, [], 0.0
    for name in STRUCTURE:
        sections.append({"section": name, "start_beat": pos})
        for root, qual, beats in spec[name]:
            r = root + transpose
            chord = [60 + r + i for i in QUAL[qual]]
            start = int(pos * beat * SR)
            dur = beats * beat
            for m in [40 + (r % 12)] + chord:
                seg = tone(midi_hz(m), dur, 0.18, harmonics)
                out[start:start + len(seg)] += seg
            for b in range(beats):
                m = 72 + r + int(rng.choice(QUAL[qual]))
                seg = tone(midi_hz(m), beat * 0.9, 0.22, harmonics)
                s = int((pos + b) * beat * SR)
                out[s:s + len(seg)] += seg
            pos += beats
    if noise_snr_db is not None:
        p = np.mean(out ** 2)
        out += np.random.default_rng(99).normal(0, np.sqrt(p / 10 ** (noise_snr_db / 10)), len(out))
    out /= np.max(np.abs(out)) + 1e-9
    return out.astype(np.float32), beat


VARIANTS = [
    {"name": "plain",    "transpose": 0,  "tempo": 1.00, "snr": None},
    {"name": "up2",      "transpose": 2,  "tempo": 1.00, "snr": None},
    {"name": "down3",    "transpose": -3, "tempo": 1.00, "snr": None},
    {"name": "slow90",   "transpose": 0,  "tempo": 0.90, "snr": None},
    {"name": "fast112",  "transpose": 0,  "tempo": 1.12, "snr": None},
    {"name": "noisy10db","transpose": 0,  "tempo": 1.00, "snr": 10},
    {"name": "combo",    "transpose": 2,  "tempo": 1.08, "snr": 15},
]
CLIP_START, CLIP_LEN = 12.0, 10.0


def main():
    ref_dir, q_dir = LAB / "references", LAB / "queries"
    ref_dir.mkdir(exist_ok=True)
    q_dir.mkdir(exist_ok=True)
    truth = []
    for sid, spec in SONGS.items():
        y, _ = render(spec)
        sf.write(ref_dir / f"{sid}.wav", y, SR)
        for v in VARIANTS:
            yq, _ = render(spec, v["transpose"], v["tempo"], harmonics=(1.0, 0.7, 0.4, 0.2), noise_snr_db=v["snr"])
            clip = yq[int(CLIP_START * SR): int((CLIP_START + CLIP_LEN) * SR)]
            name = f"{sid}__{v['name']}.wav"
            sf.write(q_dir / name, clip, SR)
            truth.append({"file": name, "song_id": sid, "transposition": v["transpose"],
                          "variant": v["name"],
                          "true_end_sec": round((CLIP_START + CLIP_LEN) * v["tempo"], 2)})
    (q_dir / "truth.json").write_text(json.dumps(truth, indent=2))
    print(f"Wrote {len(SONGS)} references and {len(truth)} queries.")


if __name__ == "__main__":
    sys.exit(main())
