# Project Live

Presentation software that follows the band. It works like ProPresenter or vMix: a library, playlists, Preview and Program, layers, themes, media, messages, timers, a stage display and lighting. On top of that it listens to the live audio, works out which song is being played and where the band is in it, and runs the lyric slides and the stage lights by itself. An operator can take over at any moment.

FYP · Nethan Kombalavithana · CB014162 · BEng (Hons) Software Engineering

---

## Quick start (macOS)

Needs: [uv](https://docs.astral.sh/uv/), Node 20+, Rust (for the Tauri shell).

```bash
uv sync                          # Python engine (Python 3.12+, in .venv)
cd desktop && npm install        # Tauri desktop shell
npm start                        # opens Project Live
```

`npm run build` in `desktop/` makes `Project Live.app` and a `.dmg` in `desktop/src-tauri/target/release/bundle/`. See [Production status](#production-status) for what the bundled app still needs.

No desktop shell? `uv run python -m core.server`, then open http://127.0.0.1:8765. The audience output is at `/audience` and the stage display at `/stage`.

The library is kept in `~/Documents/Project Live`. Set `PL_LIBRARY` to use another folder.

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
| Lighting | Looks, crossfades, follows song sections, music-reactive brightness, master level, Art-Net and sACN output, RGB / dimmer+RGB / RGBW fixtures, virtual rig |
| Control | Keyboard shortcuts, OSC over UDP (Companion, Stream Deck, TouchOSC, QLab), an HTTP API |
| Data | Every listening session is logged to `sessions/*.jsonl` (what the AI decided and what the operator corrected) as training data for the decision model |

## Architecture

```
 Tauri shell (desktop/, Rust)        starts the engine, opens windows, native file dialogs, displays
        │ loads http://127.0.0.1:8765
        ▼
 UI (ui/, HTML/CSS/JS)               operator.html · audience.html · stage.html
        │ one WebSocket: commands up; library / state / live / lights messages down
        ▼
 Core (core/, Python, FastAPI)
   show.py      single source of truth: slides, layers, theme, timers, playlists, media
   listener.py  audio in → music detector + lyric detector → show.ai_slide()
   lighting.py  looks, fades, music reaction → Art-Net / sACN at 40 fps
   osc.py       OSC remote · server.py WebSocket, HTTP API, media streaming
   songs.py     library on disk (atomic JSON writes), import
        ▼
 Engine (engine/, algorithms)
   features.py / stream.py   CENS chroma, streaming chroma (past audio only)
   identify.py               OTI + subsequence DTW song and key identification
   track.py                  online DTW position tracking
   lyrics.py                 Whisper transcription + lyric matching and tracking
```

## Keyboard

| Key | Action |
|---|---|
| → or Space / ← | Next / previous slide |
| Return | Take (Preview → Program) |
| 1–9 | Slide 1–9 of the open song |
| Esc / ⇧Esc | Clear the lyrics / clear everything |
| B · L · M | Fade to black · logo · stop media |
| ⌘L · ⌘N · ⌘F · ⌘, | Listen · new song · search · settings |
| ⌘1–4 · ⌘\ | Inspector tabs · sidebar |

## Remote control

OSC (turn it on in Settings › Remote control, default UDP 8000): `/pl/next`, `/pl/prev`, `/pl/take`, `/pl/black`, `/pl/clear/all|slide|media|props|messages`, `/pl/mode/manual|assist|auto`, `/pl/slide <n>`, `/pl/look/<Name>`, `/pl/listen/start|stop`, `/pl/message/show|hide`, `/pl/timer/<id>/start|pause|reset`.

HTTP (this Mac only): `GET /api/next`, `/api/prev`, `/api/take`, `/api/black`, `/api/listen`, `/api/stop`, `/api/clear/<layer>`, `/api/mode/<mode>`, `/api/look/<Name>`, `/api/status`.

## Tests

```bash
uv run pytest -q
```

24 tests cover: tracking accuracy on synthetic performances, teach-then-follow end to end, show state (layers, Take, Assist and Auto, arrangements, playlists, timers, media, import), OSC parsing and UDP, Art-Net and sACN packet layout and sending, lighting fades and music reaction, lyric matching, real speech through Whisper, and lyric-driven Auto mode end to end. The speech tests use the macOS `say` voice and download the Whisper model on the first run.

Research scripts from the earlier milestones: `scripts/eval_m1.py` (identification) and `scripts/simulate_live.py` (live tracking with plots).

## Production status

Works now: everything in the table above, verified on macOS (Apple Silicon) with synthetic and spoken audio.

Still to do before shipping to churches:

1. **Bundle the engine.** The `.app` runs the Python engine from this repo folder (it asks for the folder if it can't find it). Shipping needs a self-contained Python sidecar, for example PyInstaller or `uv` with a relocatable Python inside the app.
2. **Sign and notarise** the macOS app; build and test on Windows.
3. **Real band validation.** Measure song-ID time, slide timing error and false advances on recorded services (the session logs are built for this), then train the decision classifier on them.
4. **Integrations:** CCLI SongSelect, Planning Center, ProPresenter library import, NDI output, MIDI.
5. **Languages:** the speech model is English only (`*.en`); multilingual Whisper models would cover other languages.
