# Project Live

*An app built on [Project Framework](../../README.md).*


Presentation software for live shows. It works like ProPresenter or vMix: a library, playlists, Preview and Program, layers, themes, media, messages, timers, a stage display, sound inputs and a lighting console with a 3D stage. The operator runs the slides; the lights follow the song's sections and react to the band's audio.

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

**The Tauri app is the main app.** New features go into the web UI (`ui/`) only. `native/` is kept as a performance study and is not being extended: it does not have the page bar (Media, Lights and Screens pages), the look editor or the DMX patch dialog.

`native/` is the operator window rebuilt in Rust with egui, drawn on the GPU: about 7% CPU and 90 MB of memory while following a live song. It talks to the same engine over the same WebSocket, so the web UI and the native window can run side by side.

```bash
cd native && cargo run --release   # starts the engine itself if it is not already running
```

It covers the web operator window as it was before the pages were added: library, playlists (drag to add and reorder), song editor with arrangements, slide grid, Preview / Program and Take, layers, Show / Messages / Lights / Pad / AI tabs, timers, media, Teach, inputs with level and clip, the drone pad (synthesised in Rust), ⌘K palette, settings and every keyboard shortcut. Audience and Stage open as native GPU windows; pick a display for each under Screens and on a second display it opens fullscreen (F or a double-click toggles it). Videos play on the monitors and output windows (picture only, decoded by ffmpeg: `brew install ffmpeg`); the video's sound is not played yet. The web UI (`ui/`) and the Tauri app stay as they are.

## A five-minute demo

1. Two hymns are in the library. Press **+** in the sidebar to write a song, or **Import** `.txt` / OpenLyrics files. Drag songs into the playlist.
2. Click a slide: it goes to **Program**, and the next slide is staged in **Preview**. **Take** (Return) sends Preview to Program.
3. In the **Show** tab, pick a background (a preset, or any image or video from **Media**), a font, a size and a position.
4. On the **Sound** page, pick the microphone or interface input: its meter moves and the lights hear the band.
5. Open the **Lights** tab: the virtual rig changes look per section (verse, chorus, bridge) and pulses with the music. Turn on Art-Net or sACN to drive real fixtures, or run QLC+ to test.

## What it does

| Area | Features |
|---|---|
| Library | Songs with sections, arrangements (play sections in any order, repeat them), key, BPM and CCLI number, search across titles and lyrics, import from `.txt` and OpenLyrics |
| Playlists | Several playlists, section headers, drag and drop, songs and media items |
| Presenting | Preview / Program with Take, click-to-Program or click-to-Preview, next and previous, slide size zoom, keyboard control |
| Layers | Background, media, slide text, props (logo, timer), messages and fade to black, each cleared separately (Clear All, Slide, Media, Props, Message) |
| Themes | Preset or media backgrounds, 5 fonts, 4 sizes, top / centre / lower-third position, text colour, shadow, all caps, fade or cut |
| Media | Images and videos, played on the media layer or used as the background. Files stay where they are; seeking is supported |
| Messages | An audience banner with quick presets; a stage message that flashes on the stage display |
| Timers | Several countdowns: start, pause, reset, show on the screen or the stage, overtime in red |
| Stage display | Current and next slide, section, slide count, clock, timer, stage message |
| Screens | Audience and stage outputs; on a second display they open fullscreen, chosen per output |
| Sound | Microphones and interfaces (one input of a multi-channel interface, or the mix), level meters, clip warning, reconnects a dropped interface |
| Lighting | Song timelines: a song analysed (beats, sections, energy), lighting generated from a vibe in plain words, edited on lanes, played locked to the band. And a full console ([guide](docs/LIGHTING.md)): fixture library and custom types, patch with clash checks, groups, programmer (intensity, colour, position, attributes), cue lists with fade / delay / follow and GO / Back / faders, HTP / LTP merge, effects timed in beats, beat chases, a step sequencer, tap tempo, song-section cues, Art-Net / sACN / USB DMX per universe, Art-Net node discovery, DMX monitor, 3-flashes-a-second cap |
| Control | Keyboard shortcuts, OSC over UDP (Companion, Stream Deck, TouchOSC, QLab), an HTTP API |

## Project layout

```
../../packages/           Project Framework: the platform this app is built on (its own package)
contract/    commands.json + types.d.ts: every command and the state shape, generated from the code
conductor/   the engine (Python): python -m conductor
ui/          the operator window, the audience and stage outputs, the iPad remote (HTML/CSS/JS)
web/         the Svelte pages (TypeScript), built into ui/build/: Lights (3D stage, timeline, Session, Setup)
desktop/     the Mac app (Tauri): starts the engine and opens the windows
native/      an experimental operator window in Rust (performance study)
lab/         research from the earlier AI prototype (not run by the app; kept for reference)
tests/       uv run pytest -q
assets/      logo
```

## The Lights page

Built in Svelte (`web/src/lights/`), on four tabs:

- **Show**: the stage in 3D (Three.js: truss, haze beams, moving heads, bloom; drag to orbit, camera
  presets Front / House / Side / Top / Band, click fixtures to select, Arrange to drag them along the
  truss), over the song's **Arrangement** (lanes of clips under the waveform, sections and stems; drag
  and stretch clips, double-click to add, Space plays, Delete removes) or **Session** (looks × groups,
  launched on the next bar). The inspector on the right follows the selection.
- **Automation** (Show › Arrangement, the ⌁ button on a lane): curves over the song, as in Ableton
  Live, one lane per fixture group: Intensity, Colour (hue), Saturation, Pan, Tilt, Zoom, Effect speed.
  Click to add a breakpoint (snaps to beats), drag it, double-click to delete, Alt-drag a segment to
  bend it, right-click to hold a step; ✎ Draw paints on the beat grid; ↗ ↘ ∿ ⊓ ⩘ fill the section
  under the playhead. Saved per lane (`light_tl_auto`), played on top of the lane's clips.
- **Stage**: a 3D planner. Start from a stage type (End stage, Club / DJ, Proscenium, Thrust, In the
  round, T-stage with a catwalk and B-stage, Festival, Arena, Worship, TV studio, Conference) or build
  from the **Library**: drag (or click) trusses, ring trusses, truss towers, risers, steps, columns,
  scenic flats, any number of LED walls and screens, the backline (drum kit, guitar and bass amps,
  guitars, keyboard, grand piano, DJ booth, mic stands, wedges, speakers) and every fixture type
  (wash, spot and beam moving heads, zoom washes, pars, LED pixel bars, blinders, fresnels, lasers,
  strobes) onto the stage. **Scene** lists everything placed. Tools: Q select · W move · E rotate ·
  R scale · F focus · V fly · Delete · ⌘D duplicate · ⌘Z / ⇧⌘Z. **Room lights** (Dark · Dim · Work ·
  Full) light the whole space up or take it dark to see only the show; **✈ Fly** is a free camera
  (drag to look, WASD, E / Q up and down, Shift faster). Properties: position, size, turn, colour;
  LED walls show the live look, the lyric, a video or image from Media, or a colour; fixtures get
  position, how they hang, Test. Deck shapes: end, thrust, round, T + catwalk.
  Rendering: photoscanned PBR materials and a theatre HDRI from Poly Haven (CC0, `ui/assets3d/`),
  clear-coat metallic-flake paint on instruments, soft shadows, a planar reflection in the deck,
  volumetric beams, bloom; High / Medium / Low quality.
- **Setup**: the guided way in: **Rig** (add fixtures by type with the next free DMX address, patch
  sheet, Make groups, outputs, Test each fixture, a live 3D preview) → **Songs** (audio, Analyse) →
  **Vibe** (presets or your own words, Generate for every song) → **Show** (follow the band, go).
- **Console**: the full desk (patch details, outputs and DMX monitor, cue lists, sequencer, song
  follow).

After changing anything in `web/`, rebuild: `npm run build` in `project-framework/` (the desktop
app's `npm start` and `npm run build` do it for you). Without a build the page falls back to the
older plain-JS Lights screens.

## Architecture

Model, view and controller, with every feature as a **module** on both sides. Optional modules (Lights, Drone pad) can be turned off in Settings › Modules: the engine stops them and refuses their commands, and their pages, buttons and shortcuts disappear.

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
   modules/<name>/  index.js (+ its .css): lyrics · lights · sound · pad · media · screens · remote
                    lights: Show (stage.js beam view, timeline.js lanes + stems, live.js programmer) · Setup (setup.js)
        │ one WebSocket: commands up; library / state / live / lights messages down
        ▼
 Conductor (conductor/)           the engine: an App on Project Framework
   server.py        create_server + Project Live's own routes: iPad remote and PIN, HTTP API, media, song audio
   app.py           Conductor: the model + the modules, put together
   model/           show.py (the live show, single source of truth) · songs.py (library on disk)
   modules/         one feature each (each a Project Framework Module)
     lyrics.py · media.py · pad.py
     sound/     inputs and meters        devices.py   microphones, interfaces, audio files
                                         input.py     AudioInput: the open input → level, meter, audio → the lights
     lights/    lighting console         console.py (layers, show file) · playback.py (cue lists) · fx.py (beat, effects,
                                         sequencer) · timeline.py (vibe, generation, playback) · react.py (per-part reactions)
     remote/    OSC, iPad settings       osc.py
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

Events today: `section` (Program moved to a section), `level` (loudness of each audio block), `audio` (each block of the selected input), `remote` (the remote's PIN or switch changed).

## Keyboard

| Key | Action |
|---|---|
| → or Space / ← | Next / previous slide |
| Return | Take (Preview → Program) |
| 1–9 | Slide 1–9 of the open song |
| Esc / ⇧Esc | Clear the lyrics / clear everything |
| B · L · M · P · ⇧P | Fade to black · logo · stop media · drone pad · Auto Pad |
| ⌘N · ⌘F · ⌘, | New song · search · settings |
| ⌘K · ⌘1–5 · ⌘\ | Command palette · Inspector tabs · sidebar |
| ⇧1–5 | Pages: Lyrics · Lights · Sound · Media · Screens |

## Remote control

**iPad and phone remote.** Turn it on in Settings › Remote control. On any iPad, iPhone or Android phone on the same Wi-Fi, open the address shown there (for example `http://your-mac.local:8765/remote`) and enter the 6-digit PIN. Add it to the Home Screen and it opens fullscreen like an app. It shows Program and Preview with Take, Next / Prev / Black, the slides of the song (tap to go live), the setlist, lighting looks with blackout, flash and master, messages to the audience and the band, timers. It cannot change songs, media, files or settings; five wrong PINs lock that device out for a minute; New PIN signs every device out. Everything else the engine serves (the operator window, `/ws`, `/api`, media) only answers this Mac. The first time, macOS asks whether Python may accept incoming connections: allow it.

OSC (turn it on in Settings › Remote control, default UDP 8000): `/pl/next`, `/pl/prev`, `/pl/take`, `/pl/black`, `/pl/clear/all|slide|media|props|messages`, `/pl/slide <n>`, `/pl/look/<Name>`, `/pl/message/show|hide`, `/pl/timer/<id>/start|pause|reset`.

HTTP (this Mac only): `GET /api/next`, `/api/prev`, `/api/take`, `/api/black`, `/api/clear/<layer>`, `/api/look/<Name>`, `/api/status`.

## Built for a live service

| Risk on the night | What Project Live does |
|---|---|
| The engine crashes | The desktop shell restarts it within seconds; the show comes back on the same slide, layers and messages. Windows reconnect by themselves |
| The audio interface is unplugged or drops out | "Audio input lost" in the log, then it reconnects by device name every 2 s, and says when the input is back |
| A noisy band mix | Pick one input of a multi-channel interface on its tile (for example the lead vocal from the desk) instead of the mix |
| The input gain is too hot | Clipping is detected on every audio block: the input tile turns red and the log says to lower the gain |
| Music-reactive lights flash too fast | Flashes are capped at 3 a second (photosensitive epilepsy guidance), however busy the drums are |

## Tests

```bash
uv run pytest -q tests                     # in apps/project-live/ (the framework's own: ../../packages/engine/tests)
```

The tests cover: song timelines (vibe parsing, section analysis, generation for the rig, playback, the hit cap, the patch rolling into the next universe), module routing and turning modules off, show state (layers, Take, arrangements, playlists, timers, media, import), OSC parsing and UDP, the iPad remote's access rules and PIN lockout, Art-Net and sACN packet layout and sending, lighting fades and music reaction, crash restore, input channels, a dropped audio interface reconnecting, the lighting console (DMX encoding per fixture type, patch clashes, cue fades, HTP / LTP merge across lists, programmer and record, follow and beat chases, tap tempo, sequencer, per-universe Art-Net output, old-show upgrade) and its 3-flashes-a-second cap, and the app contract.

## Production status

Works now: everything above, verified on macOS (Apple Silicon).

Still to do before shipping to churches:

1. **Sign and notarise** the macOS app (it is ad-hoc signed, so Gatekeeper asks once on another Mac); build and test on Windows.
2. **Live-band validation** of the music-reactive lights at rehearsals.
3. **Integrations:** CCLI SongSelect, Planning Center, ProPresenter library import, NDI output, MIDI.
