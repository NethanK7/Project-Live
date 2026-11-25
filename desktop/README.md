# Project Live desktop app

A small Tauri shell around the Python engine. It starts the engine
(`python -m core.server`), waits for `GET /health`, then opens the operator
window at `http://127.0.0.1:<port>/`. Quitting the app stops the engine.

## Dev vs release

| | `npm start` (dev, `tauri dev`) | `npm run build` (release `.app` / `.dmg`) |
|---|---|---|
| Engine code | this repo (`core/`, `engine/`, `ui/`) | a copy bundled in the app: `Project Live.app/Contents/Resources/engine` |
| Python | the repo's `.venv` (or `uv run` if there is none) | its own environment in Application Support, created on first launch |
| uv | yours, on `PATH` | bundled: `Project Live.app/Contents/MacOS/uv` |
| Needs the repo? | yes | no. It runs on any Apple Silicon Mac |

How the app finds the engine, in order:
1. `PL_ROOT` (a repo folder): always wins, in dev and release.
2. Dev builds only: the repo it was compiled from.
3. The engine bundled in the app.
4. A folder picked before (only when there is no bundled engine).
5. Otherwise it asks you to pick the repo folder.

`npm run build` first runs `scripts/stage-engine.sh`. That script copies `core/`,
`engine/`, `ui/`, `pyproject.toml`, `uv.lock` and your `uv` binary into
`src-tauri/staged/` (gitignored). It also writes the Python version to use,
taken from `.python-version` or else the repo's `.venv`. Then it runs
`tauri build --config src-tauri/tauri.release.conf.json`, and that config adds the
staged files to the bundle. Dev builds do not use the overlay, so `npm start`
does not need the staged folder.

Overrides for staging: `PL_UV=/path/to/uv`, `PL_PYTHON=3.13`.

## First launch (release)

If the environment is missing, or was built from a different `uv.lock` or Python
version, a small "Setting up Project Live…" window appears. The app then runs:

```
uv sync --frozen --no-dev --no-install-project
```

This downloads a uv-managed Python (never the system or Homebrew Python) and the
engine's packages. It needs the internet once. In testing it took about 50 s and
used about 520 MB for the venv plus 50 MB for Python. When setup is done, the
engine starts, the operator window opens, and the setup window closes. Later
launches skip setup, and the engine answers in under 1 s.

If setup fails (for example, no internet), an error dialog shows the last lines
of uv's output and the path of the log. Fix the problem and open the app again:
setup picks up where it stopped.

The app never writes inside `Project Live.app`. Python bytecode goes to the cache
folder, and `uv.lock` is used with `--frozen`, so it is never changed.

## Where things live (release)

| What | Where |
|---|---|
| Python environment | `~/Library/Application Support/com.projectlive.desktop/venv` |
| Managed Python | `~/Library/Application Support/com.projectlive.desktop/python` |
| uv download cache, bytecode | `~/Library/Caches/com.projectlive.desktop/` (`uv/`, `pycache/`) |
| Setup log | `~/Library/Logs/com.projectlive.desktop/setup.log` |
| Engine log | `~/Library/Logs/com.projectlive.desktop/engine.log` |
| Your library (songs, shows) | `~/Documents/Project Live` (or `PL_LIBRARY`); never touched by setup |

## Reset

To rebuild the environment from scratch, quit the app and run:

```
rm -rf ~/Library/Application\ Support/com.projectlive.desktop/venv
```

The next launch runs setup again. You can also delete `python/` and
`~/Library/Caches/com.projectlive.desktop` to free all the space.

## Engine watchdog

If the engine stops unexpectedly while the app is open (a crash, or the process
is killed), the app starts it again. It uses the same command and environment and
skips setup. The windows stay open and reconnect by themselves. Restarts wait 1 s,
then 2 s, then 5 s, then 10 s each time, and every restart is written to
`engine.log`. After 5 restarts within 2 minutes the app gives up and shows an
error with the last lines of `engine.log`. Quitting the app never triggers a
restart.

## Environment variables

`PL_PORT` (default 8765), `PL_ROOT`, `PL_LIBRARY`, `PL_NO_MONITOR=1` (do not open
the microphone), `PL_MUTE=1` (do not play audio). The engine inherits all of them.

## Notes

- Apple Silicon only (the bundled uv is arm64).
- The app is ad-hoc signed, not notarized. On another Mac, Gatekeeper blocks it the
  first time. Right-click the app and choose Open, or run
  `xattr -dr com.apple.quarantine "/Applications/Project Live.app"`.
