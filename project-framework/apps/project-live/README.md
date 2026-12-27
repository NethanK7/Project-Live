# Project Live

*An app built on [Project Framework](../../README.md).*


Presentation software that follows the band. It works like ProPresenter or vMix: a library, playlists, Preview and Program, layers, themes, media, messages, timers, a stage display and lighting. On top of that it listens to the live audio, works out which song is being played and where the band is in it, and runs the lyric slides and the stage lights by itself. An operator can take over at any moment.

FYP · Nethan Kombalavithana · CB014162 · BEng (Hons) Software Engineering

---

## Quick start (macOS)

Needs: [uv](https://docs.astral.sh/uv/), Node 20+, Rust (for the Tauri shell).

```bash
# from the repository root (the Project Framework workspace)
uv sync --all-packages           # Project Framework + Project Live (Python 3.12+, in .venv)
cd project-framework/apps/project-live/desktop && npm install && npm start   # opens Project Live
```

`npm run build` in `desktop/` makes a standalone `Project Live.app` and `.dmg` in `desktop/src-tauri/target/release/bundle/`. The first launch on a new Mac sets up its own Python engine (about 50 s, needs the internet once); later launches start in under a second. See [desktop/README.md](desktop/README.md).

No desktop shell? In `project-framework/apps/project-live/`: `uv run python -m conductor`, then open http://127.0.0.1:8765. The audience output is at `/audience` and the stage display at `/stage`.

The library is kept in `~/Documents/Project Live`. Set `PL_LIBRARY` to use another folder.

### Native operator window (Rust, experimental)

**The Tauri app is the main app.** New features go into the web UI (`ui/`) only. `native/` is kept as a performance study and is not being extended: it does not have the page bar (Media, Lights, AI and Screens pages), the look editor or the DMX patch dialog.

`native/` is the operator window rebuilt in Rust with egui, drawn on the GPU: about 7% CPU and 90 MB of memory while following a live song. It talks to the same engine over the same WebSocket, so the web UI and the native window can run side by side.

```bash
cd native && cargo run --release   # starts the engine itself if it is not already running
```

It covers the web operator window as it was before the pages were added: library, playlists (drag to add and reorder), song editor with arrangements, slide grid, Preview / Program and Take, layers, Show / Messages / Lights / Pad / AI tabs, timers, media, Teach, inputs with level and clip, the drone pad (synthesised in Rust), ⌘K palette, settings and every keyboard shortcut. Audience and Stage open as native GPU windows; pick a display for each under Screens and on a second display it opens fullscreen (F or a double-click toggles it). Videos play on the monitors and output windows (picture only, decoded by ffmpeg: `brew install ffmpeg`); the video's sound is not played yet. The web UI (`ui/`) and the Tauri app stay as they are.

## A five-minute demo

1. Two hymns are in the library. Press **+** in the sidebar to write a song, or **Import** `.txt` / OpenLyrics files. Drag songs into the playlist.
2. Click a slide: it goes to **Program**, and the next slide is staged in **Preview**. **Take** (Return) sends Preview to Program.
3. In the **Show** tab, pick a background (a preset, or any image or video from **Media**), a font, a size and a position.
4. **Lyrics, no recording needed:** set Slides to **Auto**, press **Listen** and sing (or play an audio file from the Inputs row). The speech model names the song from the words and moves the slides as each line is sung.
5. **Music match:** select a song, press **Teach**, play it once and click each slide as it is sung. After that, the app also recognises it from its music in any key and at any tempo, and fires the slides at the times you clicked.
6. Open the **Lights** tab: the virtual rig changes look per section (verse, chorus, bridge) and pulses with the music. Turn on Art-Net or sACN to drive real fixtures, or run QLC+ to test.

## What it does

| Area | Features |
|---|---|
| Library | Songs with sections, arrangements (play sections in any order, repeat them), key, BPM and CCLI number, search across titles and lyrics, import from `.txt` and OpenLyrics |
| Playlists | Several playlists, section headers, drag and drop, songs and media items, a "next" hint from the AI |
| Presenting | Preview / Program with Take, click-to-Program or click-to-Preview, next and previous, slide size zoom, keyboard control |
| Layers | Background, media, slide text, props (logo, timer), messages and fade to black, each cleared separately (Clear All, Slide, Media, Props, Message) |
| Themes | Preset or media backgrounds, 5 fonts, 4 sizes, top / centre / lower-third position, text colour, shadow, all caps, fade or cut |
| Media | Images and videos, played on the media layer or used as the background. Files stay where they are; seeking is supported |
| Messages | An audience banner with quick presets; a stage message that flashes on the stage display |
| Timers | Several countdowns: start, pause, reset, show on the screen or the stage, overtime in red |
| Stage display | Current and next slide, section, slide count, clock, timer, AI status, stage message |
| Screens | Audience and stage outputs; on a second display they open fullscreen, chosen per output |
| AI · lyrics | Whisper (faster-whisper, runs on the Mac) hears the words, and fuzzy matching against the playlist lyrics finds the song and the slide. Handles repeats and skipped sections |
| AI · music | CENS chroma + OTI (key) + subsequence DTW identify a learned song; online DTW follows the position; recorded cues fire the slides |
| AI · modes | **Manual** (only reports), **Assist** (loads Preview, you Take), **Auto** (runs the slides). The operator can always override |
| Lighting | Song timelines: a song analysed (beats, sections, energy), lighting generated from a vibe in plain words, edited on lanes, played locked to the band. And a full console ([guide](docs/LIGHTING.md)): fixture library and custom types, patch with clash checks, groups, programmer (intensity, colour, position, attributes), cue lists with fade / delay / follow and GO / Back / faders, HTP / LTP merge, effects timed in beats, beat chases, a step sequencer, tap tempo, song-section cues, Art-Net / sACN / USB DMX per universe, Art-Net node discovery, DMX monitor, 3-flashes-a-second cap |
| Control | Keyboard shortcuts, OSC over UDP (Companion, Stream Deck, TouchOSC, QLab), an HTTP API |
| Data | Every listening session is logged to `sessions/*.jsonl` (what the AI decided and what the operator corrected) as training data for the decision model |

## Project layout

```
../../packages/           Project Framework: the platform this app is built on (its own package)
contract/    commands.json + types.d.ts: every command and the state shape, generated from the code
conductor/   the engine (Python): python -m conductor
ui/          the operator window, the audience and stage outputs, the iPad remote (HTML/CSS/JS)
desktop/     the Mac app (Tauri): starts the engine and opens the windows
native/      an experimental operator window in Rust (performance study)
lab/         research: evaluation and training scripts, the Whisper notebook, test audio and results
tests/       uv run pytest -q
assets/      logo
```

## Architecture

Model, view and controller, with every feature as a **module** on both sides. Optional modules (AI, Lights, Drone pad) can be turned off in Settings › Modules: the engine stops them and refuses their commands, and their pages, buttons and shortcuts disappear.

```
 Project Framework (../../packages/)                        the platform, below everything else
   window   core.js (module registry, state, actions, keys) · kit.js (patch() renderer) · shell.js (top bar,
            page bar, Settings, ⌘K) · app.css (design system) · ws.js            served at /framework/
   engine   Module, @command, @on · App · Events · Model · Hub, create_server · Access, PinGuard
   kits     dmx: profiles · rig (patch, DMX encoding) · packets (Art-Net, sACN, Enttec) · outputs
            audio: analysis (beats, sections, energy) · stems (kick, snare, hats, bass, guitar, vocals) · live (per-part hits)
        ▲
        │ Project Live is built on it
        │
 View (ui/)                       operator.html is only a frame; everything in it comes from a module
   main.js          registers Project Live's modules with the framework
   shared.js        Project Live's own helpers (section colours, media thumbnails)
   modules/<name>/  index.js (+ its .css): lyrics · lights · sound · pad · ai · media · screens · remote
                    lights: Show (stage.js beam view, timeline.js lanes + stems, live.js programmer) · Setup (setup.js)
        │ one WebSocket: commands up; library / state / live / lights messages down
        ▼
 Conductor (conductor/)           the engine: an App on Project Framework
   server.py        create_server + Project Live's own routes: iPad remote and PIN, HTTP API, media, song audio
   app.py           Conductor: the model + the listener + the modules, put together
   model/           show.py (the live show, single source of truth) · songs.py (library on disk)
   modules/         one feature each (each a Project Framework Module)
     lyrics.py · media.py · pad.py
     sound/     inputs and meters        devices.py   microphones, interfaces, audio files
     ai/        Listen and Teach         listener.py  audio → song, slide, key, tempo → show.ai_slide(); audio → the lights
     lights/    lighting console         console.py (layers, show file) · playback.py (cue lists) · fx.py (beat, effects,
                                         sequencer) · timeline.py (vibe, generation, playback) · react.py (per-part reactions)
     remote/    OSC, iPad settings       osc.py
   recognition/     song recognition, no app code
     music/     features.py (CENS chroma, key, tempo) · stream.py (live chroma) · identify.py (song + key: OTI +
                subsequence DTW) · track.py (position: online DTW) · library.py
     lyrics.py  Whisper transcription + lyric matching and tracking
```

### Writing a feature

A feature is one class. Commands are methods, their arguments come from the message by name (and are checked), and it reacts to other features through events instead of calling them:

```python
from project_framework import Module, command, on

class Fog(Module):
    id, title, optional = "fog", "Fog machine", True      # optional: a switch in Settings › Modules

    def state(self):                                      # added to the state every window receives
        return {"fog": {"level": self.level}}

    @command                                              # handles {"type": "fog", "level": 0.5}
    def fog(self, level: float):
        self.level = level

    @on("section")                                        # the show moved to a new section
    def puff_on_chorus(self, section, song_id=None):
        if "chorus" in section.lower(): ...
```

Add it to `MODULES` in `conductor/modules/__init__.py`, then give the window a `ui/modules/fog/index.js` with the same `id` (the contract is at the top of `project-framework/packages/ui/core.js`) and import it in `ui/main.js`. Its page appears in the page bar, its switch in Settings › Modules, its shortcuts in the shortcuts list and its commands in ⌘K.

Events today: `section` (Program moved to a section), `operator` (a person moved the slides), `level` (loudness of each audio block), `idle` (listening or recording ended), `remote` (the remote's PIN or switch changed).

## Keyboard

| Key | Action |
|---|---|
| → or Space / ← | Next / previous slide |
| Return | Take (Preview → Program) |
| 1–9 | Slide 1–9 of the open song |
| Esc / ⇧Esc | Clear the lyrics / clear everything |
| B · L · M · P · ⇧P | Fade to black · logo · stop media · drone pad · Auto Pad |
| ⌘L · ⌘N · ⌘F · ⌘, | Listen · new song · search · settings |
| ⌘K · ⌘1–5 · ⌘\ | Command palette · Inspector tabs · sidebar |
| ⇧1–6 | Pages: Lyrics · Lights · Sound · AI · Media · Screens |

## Remote control

**iPad and phone remote.** Turn it on in Settings › Remote control. On any iPad, iPhone or Android phone on the same Wi-Fi, open the address shown there (for example `http://your-mac.local:8765/remote`) and enter the 6-digit PIN. Add it to the Home Screen and it opens fullscreen like an app. It shows Program and Preview with Take, Next / Prev / Black, the slides of the song (tap to go live), the setlist, lighting looks with blackout, flash and master, messages to the audience and the band, timers, the slide mode and Listen. It cannot change songs, media, files or settings; five wrong PINs lock that device out for a minute; New PIN signs every device out. Everything else the engine serves (the operator window, `/ws`, `/api`, media) only answers this Mac. The first time, macOS asks whether Python may accept incoming connections: allow it.

OSC (turn it on in Settings › Remote control, default UDP 8000): `/pl/next`, `/pl/prev`, `/pl/take`, `/pl/black`, `/pl/clear/all|slide|media|props|messages`, `/pl/mode/manual|assist|auto`, `/pl/slide <n>`, `/pl/look/<Name>`, `/pl/listen/start|stop`, `/pl/message/show|hide`, `/pl/timer/<id>/start|pause|reset`.

HTTP (this Mac only): `GET /api/next`, `/api/prev`, `/api/take`, `/api/black`, `/api/listen`, `/api/stop`, `/api/clear/<layer>`, `/api/mode/<mode>`, `/api/look/<Name>`, `/api/status`.

## Built for a live service

| Risk on the night | What Project Live does |
|---|---|
| The engine crashes | The desktop shell restarts it within seconds; the show comes back on the same slide, mode, layers and messages, and listening resumes. Windows reconnect by themselves |
| The audio interface is unplugged or drops out | "Audio input lost" in the log, then it reconnects by device name every 2 s, and says when the input is back |
| A noisy band mix | Pick one input of a multi-channel interface on its tile (for example the lead vocal from the desk) instead of the mix |
| The AI is wrong | It only moves forward one slide by itself; a jump (repeat, skip, other song) on weak evidence is staged in Preview instead of going live. Any operator click becomes the AI's new position, so it never fights the operator |
| A single misheard window | The lyric tracker keeps a probability over all slides (an HMM): one window cannot move the slide far, identical chorus slides resolve to the copy nearest ahead, and a real jump wins after a couple of windows agree |
| Speech model on the GPU fails | It falls back to the CPU and carries on |
| The input gain is too hot | Clipping is detected on every audio block: the input tile turns red and the log says to lower the gain (clipped vocals wreck recognition) |
| The Mac is too slow for the speech model | Each window's processing time shows in the AI panel; if it runs slower than real time for 5 windows, it says so and suggests a smaller model |
| Music-reactive lights flash too fast | Flashes are capped at 3 a second (photosensitive epilepsy guidance), however busy the drums are |

## How well it follows real recordings

`lab/scripts/eval_lyrics.py` replays a recording exactly as the live listener hears it (5 s window every 1 s, same model and tracker), against the song plus distractor songs, and scores it against true line timings:

```bash
uv run python lab/scripts/eval_lyrics.py "song.mp3"          # builds a reference from the recording itself
```

Measured on two studio recordings with a full band (no isolated vocal), base.en on the Apple GPU (0.1 s per window):

| Recording | Song named | Right words on screen | Slide change timing | Wrong changes |
|---|---|---|---|---|
| Holy Forever (worship, 27 slides) | 4 s after the first line | 67% of the time | median +1.5 s | 0 of 24 |
| Paint My Love (ballad, 15 slides) | 3 s after the first line | 76% of the time | median +0.4 s | 0 of 12 |

What moved the numbers: fitting the tracker's settings to these recordings with `lab/scripts/tune_tracker.py` (64 → 67% and 72 → 76%, the wrong change gone; each song also improved when tuned only on the other), windows every 1 s instead of 2 s (+17 points on Holy Forever), the HMM tracker (wrong changes 3 → 0 on Holy Forever), and comparing the words on screen rather than slide numbers (a repeated chorus is the same slide to the audience). Feeding the model the upcoming lyrics made it worse (hallucinated lines), and the larger small.en model did not help on average. The rest of the gap is the speech model mishearing sung words over a full band; a direct vocal feed from the desk is the biggest real-world improvement.

## Tests

```bash
uv run pytest -q tests                     # in apps/project-live/ (the framework's own: ../../packages/engine/tests)
```

77 tests cover: song timelines (vibe parsing, section analysis, generation for the rig, playback locked to the band, the hit cap, the patch rolling into the next universe), module routing and turning modules off, tracking accuracy on synthetic performances, teach-then-follow end to end, show state (layers, Take, Assist and Auto, arrangements, playlists, timers, media, import), OSC parsing and UDP, Art-Net and sACN packet layout and sending, lighting fades and music reaction, the lyric tracker (forward flow, echoes, real repeats, song switching), real speech through Whisper, lyric-driven Auto mode end to end, crash restore, input channels, a dropped audio interface reconnecting, the Auto confidence gate, operator clicks moving the AI, the lighting console (DMX encoding per fixture type, patch clashes, cue fades, HTP / LTP merge across lists, programmer and record, follow and beat chases, tap tempo, sequencer, per-universe Art-Net output, old-show upgrade) and its 3-flashes-a-second cap on strobes, sequencer hits and music hits, and session-log labelling and training. The speech tests use the macOS `say` voice and download the Whisper model on the first run.

## Training the AI on your own services

Every Listen session writes `sessions/*.jsonl`: each window's words, the tracker's evidence (belief, margin, fit score, speech-model time) and every AI and operator slide change.

```bash
uv run python lab/scripts/train_decision.py           # label AI decisions by what the operator did next, train the go-live model
uv run python lab/scripts/tune_tracker.py lab/results/eval  # fit the tracker's settings to recordings (made with eval_lyrics.py --save/--cache)
uv run python lab/scripts/export_dataset.py            # cut taught songs (and --rec recordings) into clips for fine-tuning Whisper
```

Fine-tune the speech model on sung lyrics in Google Colab with `training/finetune_whisper_colab.ipynb` (free T4 GPU). Put the folder it gives you in `<library>/models/`, and it shows up under Speech model as **Trained: …**.

Research scripts: `lab/scripts/eval_lyrics.py` (lyric following on real recordings), `lab/scripts/eval_m1.py` (music identification) and `lab/scripts/simulate_live.py` (music tracking with plots).

## Production status

Works now: everything above, verified on macOS (Apple Silicon) with synthetic audio, spoken audio and two real full-band recordings.

Still to do before shipping to churches:

1. **Sign and notarise** the macOS app (it is ad-hoc signed, so Gatekeeper asks once on another Mac); build and test on Windows.
2. **Live-band validation.** Run it at rehearsals with a vocal feed, measure with the session logs (`sessions/*.jsonl`), then train the decision classifier on them.
3. **Integrations:** CCLI SongSelect, Planning Center, ProPresenter library import, NDI output, MIDI.
4. **Languages:** the speech model is English only (`*.en`); multilingual Whisper models would cover other languages.
