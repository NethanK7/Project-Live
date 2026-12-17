# Project Framework

A framework for live-show software: apps that run a show while it happens (lyrics, lighting,
sound, stage screens) and have to stay responsive, recoverable and easy to extend.

```
project-framework/            the framework (the product)
  pyproject.toml              package "project-framework"
  README.md                   the guide: concepts, API, your first app
  src/project_framework/      engine: App, Module, @command, @on, Events, StateModel, server; kits/dmx, kits/audio
  ui/                         window: core.js, kit.js, shell.js, app.css, ws.js
  tests/                      the framework alone
  examples/hello/             the smallest app

apps/                         apps built on the framework
  project-live/               Project Live: presentation software that follows the band

pyproject.toml, uv.lock       one uv workspace: the framework and every app
```

## Apps

| App | What it is |
|---|---|
| [Project Live](apps/project-live/README.md) | Lyrics, lighting and sound for live bands. It listens to the band, finds the song and where they are in it, and runs the slides and the lights (a full lighting console, song timelines from a vibe in plain words, lights that react to the kick, snare, bass, guitar and vocals). Mac app, iPad remote, OSC. |
| [hello](project-framework/examples/hello/app.py) | The smallest app: a counter, a switchable module, one page. Start here. |

## Get going

```bash
uv sync --all-packages                                   # the framework and every app, in .venv
uv run pytest project-framework/tests -q                 # the framework's tests
uv run python project-framework/examples/hello/app.py    # the hello app on http://127.0.0.1:8770
cd apps/project-live && uv run python -m conductor       # Project Live on http://127.0.0.1:8765
```

## Making a new app

1. Make `apps/<name>/` with a `pyproject.toml` that depends on `project-framework` (see Project Live's).
2. Write a `StateModel` for its state and a `Module` per feature (the framework guide walks through it).
3. Serve it with `create_server`, give it a `ui/` whose `main.js` registers window modules with
   `/framework/core.js`, and it has the shell (top bar, page bar, Settings, ⌘K, shortcuts) for free.

`uv sync --all-packages` picks up the new app automatically (the workspace includes `apps/*`).

See **[project-framework/README.md](project-framework/README.md)** for the full guide.
