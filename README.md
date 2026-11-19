# Project Live — Real-Time Music Synchronization

Live band audio in → song, key, position and section out → lyrics and stage lighting driven from one shared performance state.

FYP · Nethan Kombalavithana · CB014162 · BEng (Hons) Software Engineering

## Run the app

```bash
uv sync                      # once: Python engine
cd app && npm install        # once: desktop shell
npm start                    # opens Project Live
```

1. **Teach**: select a song, choose the audio input (microphone, or an audio file to demo without a band), press Record, and click each slide as it is sung. Stop to save.
2. **Listen**: set the mode to Auto and press Start listening. Play the song again: the app identifies it, follows the position and changes the slides.

Layout: `engine/` listening algorithms · `core/` show state, listener and WebSocket server · `ui/` operator, audience and stage screens · `app/` Electron shell · `library/` songs and learned recordings.

## Status

| Milestone | What | Status |
|---|---|---|
| M1 | Offline song + key identification (CENS + OTI + subsequence DTW) | Done |
| M2 | Simulated live: stream a file in chunks, track position with Online DTW (`scripts/simulate_live.py`) | Done (synthetic audio) |
| M3 | Real mic / desk input | |
| M4 | WebSocket state bus | |
| M5 | Lyric + lighting (Art-Net/sACN) subscribers | |
| M6 | Electron operator app | |
| M7 | Evaluation harness + end-to-end latency | |

## Setup

```bash
uv sync                           # Python 3.12 env in .venv, then prefix commands with `uv run`
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

## Run Milestone 1

```bash
python scripts/make_test_audio.py   # synthetic songs + live-style variants
python scripts/build_library.py     # offline: precompute reference features
python scripts/eval_m1.py           # accuracy, key, position error, latency
```

Identify a single clip:

```bash
python scripts/identify_clip.py queries/song_c__up2.wav
```

## Using your own songs

1. Put reference recordings (wav/mp3/flac) in `references/` — the file name becomes the song ID.
2. `python scripts/build_library.py`
3. Record a clip of the band playing one of them and run `identify_clip.py` on it.

## How identification works

1. **CENS chroma** — 12 pitch-class energies per ~93 ms frame, smoothed so it tolerates dynamics and timing differences.
2. **OTI** — rotate the clip's pitch-class profile through all 12 shifts against each reference; the winning shift *is* the key offset.
3. **Subsequence DTW** — find where the shifted clip fits inside each reference, tolerating tempo change. Lowest normalised cost wins; the path end is the first position estimate, handed to the online tracker in M2.

## Layout

```
engine/
  features.py   audio loading, CENS
  library.py    offline reference library
  identify.py   OTI + subsequence DTW identification
  timing.py     per-stage latency logging (Gap 4)
scripts/        CLIs and evaluation
references/     reference songs
queries/        test clips + truth.json
results/        library + evaluation output
```

## Caveat

The synthetic results are a smoke test. They prove the pipeline runs and handles transposition, tempo and noise in principle; real validation requires live-band recordings.
