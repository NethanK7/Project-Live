fn main() {
    // Declaring the app commands makes them permission-controlled, so the
    // capability in capabilities/default.json can grant them to the core's
    // http://127.0.0.1 origin (and to nothing else).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "pick_audio",
            "pick_media",
            "pick_files",
            "displays",
            "open_output",
            "close_output",
            "outputs",
            "window_drag",
        ]),
    ))
    .expect("tauri build script failed");
}
