# Project Framework

A standalone, cross-platform framework for building real-time **Web, Desktop (macOS/Windows), iOS, and Android** apps from one modular Python + TypeScript/Svelte architecture. **[Project Live](apps/project-live/README.md)** is the flagship app built on it.

```
                         ┌───────────────────────── Project Framework ─────────────────────────┐
 Clients                 │ Web / Desktop  packages/ui (core.js, kit.js, shell.js, Svelte 5)   │
 (Web, Desktop,          │ Universal SDK  packages/sdk (@project-framework/sdk)               │
  iOS, Android)          │ Mobile (iOS &  packages/mobile (Capacitor, PWA, haptics, safe-area)│
                         │  Android)      + Swift (ProjectClient.swift) & Kotlin codegen      │
                         ├──────────── one WebSocket: commands up, state down ──────────────────┤
 Engine (Python)         │ server.py Hub, create_server, Access, PinGuard · cli.py (`pf`)     │
                         │ app.py    App: routes commands, events, modules on / off, lifecycle  │
                         │ module.py Module, @command, @on · events.py Events · model.py StateModel  │
                         ├──────────────────────────────── kits ────────────────────────────────┤
                         │ kits.dmx    fixture library, patch, DMX encoding, Art-Net/sACN/USB    │
                         │ kits.audio  beats, sections, energy, stems; live hits per instrument  │
                         └──────────────────────────────────────────────────────────────────────┘
 Flagship App              Project Live (apps/project-live)  ·  examples/hello
```

## CLI & Cross-Platform Targets (`pf`)

```bash
# 1. Inspect installed kits and targets
uv run pf info

# 2. Scaffold a brand-new Web + Desktop + iOS/Android app
uv run pf new my-app --target all

# 3. Generate JSON, TypeScript, Swift (iOS), and Kotlin (Android) clients from your engine
uv run pf contract app:build_app --out contract --mobile
```

| Target | How it ships |
|---|---|
| **Web / PWA** | Built-in FastAPI server + `packages/ui` + `manifest.webmanifest` |
| **Desktop (macOS / Windows)** | Tauri v2 shell (`apps/project-live/desktop/`) or native Rust |
| **iOS & Android (Hybrid)** | `@project-framework/mobile` + Capacitor (`npm run ios` / `npm run android`) |
| **iOS & Android (Native)** | `pf contract --mobile` generates `ProjectClient.swift` & `ProjectClient.kt` |

## Layout

```
pyproject.toml, uv.lock     one uv workspace: the framework and every app (uv sync --all-packages)
packages/
  engine/                   the Python package "project-framework" (pip install project-framework[audio] for the audio kit)
    src/project_framework/
      __init__.py           App, Module, command, on, Events, StateModel, Hub, create_server, Access, PinGuard
      app.py                command routing, lifecycle, modules on / off
      module.py             Module + @command / @on
      events.py             the publish / subscribe bus
      model.py              StateModel: state, providers, module switches, say, changed
      server.py             FastAPI + WebSockets around an App; who may connect
      contract.py           writes an app's contract (commands.json, types.d.ts) from its code
      kits/dmx/             profiles, rig, packets, outputs
      kits/audio/           analysis, stems, live
    tests/                  the framework alone
  ui/                       the window side: core.js, kit.js, shell.js, app.css, ws.js
                            (served at /framework/; shipped inside the engine package)
    svelte/                 the Svelte kit: engine bridge, controls, layout (see below)
apps/                       apps built on the framework (not part of the package you ship)
  project-live/             Project Live: presentation software that follows the band
examples/hello/             the smallest app
package.json                one npm workspace: the Svelte kit and every app's web/ folder
```

## The idea

An app is a **model** (the state) and **modules** (features). A module owns commands, reacts to
events, adds to the state, and starts and stops. Modules never call each other: they talk through
events, so any optional module can be switched off at runtime and the rest carry on. Every window
receives the whole state on connect and every change after it, and sends commands back.

## Quick start

```bash
uv run python examples/hello/app.py     # from project-framework/; then open http://127.0.0.1:8770
```

`examples/hello/app.py` is a whole app in 40 lines:

```python
from project_framework import App, Hub, Module, StateModel, command, create_server, on

class Board(StateModel):                                   # the state
    def __init__(self, publish):
        super().__init__(publish)
        self.count = 0
    def state(self):
        return {"count": self.count}

class Counter(Module):                                # a feature
    id, title = "counter", "Counter"
    @command                                          # handles {"type": "add", "by": 2}
    def add(self, by: int = 1):
        self.show.count += by
        self.app.events.emit("added", by)
        self.show.changed()

class Confetti(Module):                               # an optional feature: a switch in Settings
    id, title, optional = "confetti", "Confetti", True
    @on("added")
    def cheer(self, by):
        self.show.say(f"+{by}!")

hub = Hub()
core = App(Board(hub.publish), hub.publish, [Counter, Confetti])
web = create_server(core, hub, ui="ui", pages={"/": "index.html"}, title="Hello")
```

And its window (`examples/hello/ui/main.js`):

```js
import { app, start } from '/framework/core.js';
import shell from '/framework/shell.js';

app.brand = { name: 'Hello' };
app.register(shell);
app.register({
  id: 'counter', title: 'Counter', icon: 'plus', page: true,
  render: () => `<h2>${app.S.count}</h2><button class="btn primary" data-act="counter.add">Add one</button>`,
  actions: { add: () => app.send({ type: 'add', by: 1 }) },
  keys: { ' ': ['Add one', () => app.send({ type: 'add', by: 1 })] },
});
start();
```

## Engine API

| | |
|---|---|
| `Module` | `id`, `title`, `optional`; `state()` adds keys to the state; `start()` / `stop()` |
| `@command` / `@command("name")` | the method handles that command; message fields arrive as keyword arguments by name; `int` / `float` / `str` / `bool` annotations convert; a missing field is refused with a clear message; may be `async` |
| `@on("event")` | the method runs on that event, only while its module is on |
| `App(model, publish, modules, **services)` | routes commands (`await app.run(msg)` logs problems instead of failing), `app.events`, `app.enabled(id)`; extra keywords become `app.<name>` (shared services) |
| `StateModel` | ready-made state: override `state()`; `changed()` publishes; `say(text)` logs; module switches are saved to its settings file |
| `Events` | `on(name, fn)`, `emit(name, *args)`; a failing handler is logged and skipped |
| `Hub`, `create_server(core, hub, ui, pages, title, version, allowed)` | the WebSocket engine and the FastAPI app: `/ws`, `/health`, your pages at `/`, your files at `/ui/`, the framework's at `/framework/` |
| `Access(allowed)`, `PinGuard` | who may connect (default: this computer only); PINs with a lockout after five wrong tries |

## Window API (`/framework/core.js`)

A window module is a plain object: `{ id, title, icon, order, page, render(), live(), liveRender,
actions, slots, keys, palette(), settings, init(), onState() }`. The full contract is at the top of
`packages/ui/core.js`. Markup is template strings; `patch(el, html)` updates the page in
place (no flicker, focus and iframes kept). Buttons and fields call module actions with
`data-act`, `data-change`, `data-input` and `data-enter="module.action"`. Modules add to each other's
screens through **slots** (`app.slot("name")`), never by importing each other.

A page can also be a **component**: give the module `mount(el)` instead of `render()`. The shell
calls it once with the empty page element and keeps the function it returns to unmount it (when the
operator turns the module off). That is how Svelte pages live in the same shell as plain-JS ones.

## Svelte kit (`packages/ui/svelte/`)

For pages that need more than template strings (a timeline, a 3D view, drag and drop), write them in
Svelte 5 + TypeScript with the kit. It uses the design tokens in `app.css`, so both kinds of page
look the same.

| | |
|---|---|
| `engine<State, Commands>()` | the engine as Svelte state: `S`, `L`, `lights`, `LV`, `connected`, and `send(type, fields)` type-checked against the app's contract |
| Controls | `Button`, `Fader` (horizontal / vertical, keys, double-click reset), `Knob`, `Meter`, `Toggle`, `Select`, `Segmented`, `ColorDot` |
| Layout | `Panel` (Resolve-style header), `Prop` (label + control), `Tabs`, `Steps` (a guided setup), `Pill`, `Empty`, `Icon` |
| `drag(opts)` | pointer dragging with capture, as an attachment: `{@attach drag({ onMove })}` |

An app builds its Svelte pages with Vite as a library (`/framework/*` stays external: the window has
already loaded `core.js`), and the module loads the build and hands it `mount`. Project Live's
`apps/project-live/web/` is the worked example. One npm workspace (`package.json` here) holds the kit
and every app's web folder:

```bash
npm install            # once
npm run build          # every app's Svelte pages
npm run check          # types and accessibility (svelte-check)
```

## Kits

- **`kits.dmx`**: `profiles` (built-in fixture types, `clean_profile` for custom ones), `rig`
  (`next_address`, `clashes`, `defaults`, `encode` attribute values to DMX bytes: 16-bit pan/tilt,
  RGBW white extraction, virtual dimmers), `packets` (ArtDmx, ArtPoll, sACN E1.31 with priority,
  Enttec DMX USB Pro), `outputs` (one route per universe, Art-Net discovery, USB ports).
- **`kits.audio`** (`pip install project-framework[audio]`): `analysis.analyse(y, sr)` (tempo, a
  beat grid over the whole song, energy, waveform, sections named intro / verse / build / drop /
  breakdown / outro), `stems.stems(y, sr)` (kick, snare, hats, bass, guitar, vocals: level curves and
  hit times, no AI model needed), `live.LiveStems` (the same parts from live audio, block by block,
  under 1% of one CPU core).

## Tests

```bash
uv run pytest packages/engine/tests -q          # the framework alone: no app code is imported
uv run pytest apps/project-live/tests -q        # Project Live
```

## Versioning

0.1.0. The names in "Engine API" and "Window API" are the public API; anything else may change.
A breaking change to the public API bumps the minor version until 1.0.
