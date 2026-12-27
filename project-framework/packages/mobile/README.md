# @project-framework/mobile

Build **iOS**, **Android**, and **PWA** apps from any Project Framework project.

## Quick start

```bash
pf new my-app --target all
cd my-app
npm install
npm run ios       # opens Xcode for iOS / iPadOS
npm run android   # opens Android Studio for Android
```

Or generate native **Swift (iOS)** and **Kotlin (Android)** client bindings straight from your Python engine:

```bash
pf contract app:build_app --out contract --mobile
# Writes: commands.json, types.d.ts, ProjectClient.swift, ProjectClient.kt
```
