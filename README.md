# Project Live

**Live presentation, stage display, and DMX lighting console — powered by [Project Framework](project-framework/README.md).**

Project Live is the flagship showcase application built on top of **Project Framework**: our standalone, cross-platform framework for building real-time **Web, Desktop (macOS/Windows), iOS, and Android** apps from one modular Python + Web/Svelte architecture.

---

## Showcase: Project Live (`project-framework/apps/project-live/`)
- **Presenting:** Preview & Program monitors, Take transitions, layers (Background, Slide, Media, Logo, Timers, Messages), arrangements, and playlists.
- **Stage Lighting Console:** 3D stage visualizer, multi-lane song timelines generated from audio beats/sections/vibes, live 6-part audio-reactive stems (`kick`, `snare`, `hats`, `bass`, `guitar`, `vocals`), and Art-Net / sACN / USB DMX output.
- **Ambient Drone Pad:** Built-in multi-oscillator synth pad with smooth key crossfades.
- **Remote Control:** Mobile-ready web remote (`/remote`), OSC, and HTTP API.

```bash
cd project-framework
uv sync --all-packages
cd apps/project-live/desktop && npm start          # launch Project Live desktop app
```

---

## The Standalone Framework: Project Framework (`project-framework/`)

Project Framework is completely decoupled from Project Live and packaged to build **any** real-time app across **Web, Desktop, iOS, and Android**:

| Package | Purpose |
|---|---|
| `packages/engine` (`project-framework`) | Python `App`, `Module`, `@command`, `@on`, `Events`, `StateModel`, FastAPI/WebSocket server, `pf` CLI, and `kits.dmx` / `kits.audio` |
| `packages/ui` (`@project-framework/ui`) | Vanilla JS + Svelte 5 UI kit, DOM patcher, command palette (`⌘K`), design system |
| `packages/sdk` (`@project-framework/sdk`) | Zero-dependency universal WebSocket client for Web, Desktop, iOS, Android & Node |
| `packages/mobile` (`@project-framework/mobile`) | Capacitor iOS & Android + PWA bridge (haptics, wake-lock, safe-area CSS) |

```bash
# Scaffold a new Web + Desktop + iOS/Android app in one command:
uv run --directory project-framework pf new my-app --target all

# Generate TypeScript, Swift (iOS), and Kotlin (Android) clients from your Python engine:
uv run --directory project-framework pf contract my_app:build_app --out contract --mobile
```

See **[project-framework/README.md](project-framework/README.md)** for full framework documentation, and **[apps/project-live/README.md](project-framework/apps/project-live/README.md)** for Project Live.
