// Project Live desktop shell (Tauri).
// Starts the Python core, then opens the operator window and the output screens.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::{Mutex, OnceLock};
use std::thread::sleep;
use std::time::Duration;

use tauri::{AppHandle, LogicalPosition, Manager, Monitor, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const INIT_JS: &str = include_str!("init.js");
const BACKGROUND: tauri::window::Color = tauri::window::Color(0x0e, 0x10, 0x14, 0xff);

/// The Python core. Global so every exit path (quit, signal) can reach it.
static CORE: Mutex<Option<Child>> = Mutex::new(None);

fn port() -> u16 {
    std::env::var("PL_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8765)
}

/// The repo folder that holds `core/`, found once at startup by `find_root`.
static ROOT: OnceLock<PathBuf> = OnceLock::new();

fn is_root(dir: &Path) -> bool {
    dir.join("core").join("server.py").is_file()
}

/// Where the folder the user picked is remembered between launches.
fn saved_root_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("root.txt"))
}

/// The Project Live folder: `PL_ROOT`, else where this was compiled from,
/// else the folder picked last time, else ask the user to pick it (and remember it).
fn find_root(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Some(p) = std::env::var_os("PL_ROOT").filter(|p| !p.is_empty()) {
        candidates.push(PathBuf::from(p));
    }
    candidates.push(PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../..")));
    if let Some(saved) = saved_root_file(app).and_then(|f| std::fs::read_to_string(f).ok()) {
        candidates.push(PathBuf::from(saved.trim()));
    }
    if let Some(found) = candidates.into_iter().find(|d| is_root(d)) {
        return found.canonicalize().map_err(|e| e.to_string());
    }

    app.dialog()
        .message("Project Live could not find its engine.\n\nChoose the Project Live folder (the one that contains the core folder).")
        .title("Project Live")
        .kind(MessageDialogKind::Info)
        .blocking_show();
    loop {
        let picked = app
            .dialog()
            .file()
            .set_title("Choose the Project Live folder")
            .blocking_pick_folder()
            .and_then(|f| f.into_path().ok())
            .ok_or("No Project Live folder was chosen.")?;
        if is_root(&picked) {
            if let Some(file) = saved_root_file(app) {
                let _ = std::fs::create_dir_all(file.parent().unwrap());
                let _ = std::fs::write(&file, picked.to_string_lossy().as_bytes());
            }
            return picked.canonicalize().map_err(|e| e.to_string());
        }
        app.dialog()
            .message(format!("{} is not the Project Live folder (it has no core/server.py). Please choose again.", picked.display()))
            .title("Project Live")
            .kind(MessageDialogKind::Warning)
            .blocking_show();
    }
}

fn start_core(app: &AppHandle) -> Result<(), String> {
    let root = find_root(app)?;
    let _ = ROOT.set(root.clone());
    let port = port().to_string();
    let venv_python = root.join(".venv").join("bin").join("python");
    let mut cmd = if venv_python.exists() {
        let mut c = Command::new(venv_python);
        c.args(["-m", "core.server", "--port", &port]);
        c
    } else {
        let mut c = Command::new("uv");
        c.args(["run", "python", "-m", "core.server", "--port", &port]);
        c
    };
    // An app opened from Finder gets a minimal PATH; add the usual places `uv` lives.
    let home = std::env::var("HOME").unwrap_or_default();
    let path = format!(
        "{}:{home}/.local/bin:{home}/.cargo/bin:/opt/homebrew/bin:/usr/local/bin",
        std::env::var("PATH").unwrap_or_default()
    );
    // The rest of our environment (PL_LIBRARY, PL_NO_MONITOR, PL_MUTE, ...) is inherited.
    // Own process group, so `uv run` and the python under it can be stopped together.
    cmd.current_dir(&root).env("PATH", path).process_group(0);
    let child = cmd.spawn().map_err(|e| format!("Could not start the engine: {e}"))?;
    *CORE.lock().unwrap() = Some(child);
    Ok(())
}

fn kill_core() {
    let Some(mut child) = CORE.lock().unwrap().take() else { return };
    if matches!(child.try_wait(), Ok(Some(_))) {
        return;
    }
    let group = child.id() as libc::pid_t;
    unsafe { libc::killpg(group, libc::SIGTERM) };
    for _ in 0..20 {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        sleep(Duration::from_millis(100));
    }
    unsafe { libc::killpg(group, libc::SIGKILL) };
    let _ = child.wait();
}

fn core_exited() -> bool {
    match CORE.lock().unwrap().as_mut() {
        Some(child) => matches!(child.try_wait(), Ok(Some(_))),
        None => true,
    }
}

fn health_ok() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port()));
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(500)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    if s.write_all(b"GET /health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n").is_err() {
        return false;
    }
    let mut buf = [0u8; 5];
    s.read_exact(&mut buf).is_ok() && &buf == b"HTTP/"
}

fn wait_for_core() -> Result<(), String> {
    for _ in 0..150 {
        if health_ok() {
            return Ok(());
        }
        if core_exited() {
            return Err("The engine stopped while starting".into());
        }
        sleep(Duration::from_millis(200));
    }
    Err("The engine did not start".into())
}

fn url(route: &str) -> WebviewUrl {
    WebviewUrl::External(format!("http://127.0.0.1:{}{route}", port()).parse().unwrap())
}

fn open_operator(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, "operator", url("/"))
        .title("Project Live")
        .inner_size(1440.0, 900.0)
        .min_inner_size(1100.0, 680.0)
        .background_color(BACKGROUND)
        .initialization_script(INIT_JS);
    // Traffic lights over the UI's own top bar, like Electron's hiddenInset.
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(LogicalPosition::new(19.0, 24.0));
    let window = builder.build()?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            handle.exit(0);
        }
    });
    Ok(())
}

const OUTPUT_KINDS: [&str; 2] = ["audience", "stage"];

fn is_primary(monitor: &Monitor, primary: Option<&Monitor>) -> bool {
    primary.is_some_and(|p| p.position() == monitor.position() && p.size() == monitor.size())
}

/// Where an output window should go: fullscreen on a monitor, or `None` for a normal window.
/// With `display`, that display if it exists and is not the primary one.
/// Without it, audience takes the first external display and stage the second.
fn output_target(app: &AppHandle, kind: &str, display: Option<usize>) -> tauri::Result<Option<Monitor>> {
    let primary = app.primary_monitor()?;
    let monitors = app.available_monitors()?;
    Ok(match display {
        Some(i) => monitors.into_iter().nth(i).filter(|m| !is_primary(m, primary.as_ref())),
        None => {
            let mut external = monitors.into_iter().filter(|m| !is_primary(m, primary.as_ref()));
            if kind == "audience" { external.next() } else { external.nth(1) }
        }
    })
}

fn build_output_window(app: &AppHandle, kind: &str, target: Option<&Monitor>) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, kind, url(&format!("/{kind}")))
        .title(format!("Project Live · {kind}"))
        .background_color(BACKGROUND)
        .initialization_script(INIT_JS);
    let builder = match target {
        Some(monitor) => {
            let at: LogicalPosition<f64> = monitor.position().to_logical(monitor.scale_factor());
            builder.position(at.x, at.y).decorations(false).fullscreen(true)
        }
        None => builder.inner_size(960.0, 540.0),
    };
    builder.build()?;
    Ok(())
}

/// Opens (or focuses) an output window. With `display`, an already open window
/// that is somewhere else is closed and reopened in the right place.
async fn open_output_window(app: &AppHandle, kind: &str, display: Option<usize>) -> tauri::Result<()> {
    let target = output_target(app, kind, display)?;
    if let Some(existing) = app.get_webview_window(kind) {
        let in_place = match &target {
            Some(m) => {
                existing.is_fullscreen().unwrap_or(false)
                    && existing.current_monitor().ok().flatten().is_some_and(|c| c.position() == m.position())
            }
            None => !existing.is_fullscreen().unwrap_or(false),
        };
        if display.is_none() || in_place {
            return existing.set_focus();
        }
        existing.destroy()?;
        // The label is only free once the old window is really gone.
        for _ in 0..50 {
            if app.get_webview_window(kind).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
    build_output_window(app, kind, target.as_ref())
}

#[derive(serde::Serialize)]
struct Display {
    index: usize,
    name: String,
    width: f64,
    height: f64,
    scale: f64,
    primary: bool,
}

#[tauri::command]
fn displays(app: AppHandle) -> Result<Vec<Display>, String> {
    let primary = app.primary_monitor().map_err(|e| e.to_string())?;
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(monitors
        .iter()
        .enumerate()
        .map(|(index, m)| {
            let size = m.size().to_logical::<f64>(m.scale_factor());
            Display {
                index,
                name: m.name().cloned().unwrap_or_else(|| format!("Display {}", index + 1)),
                width: size.width,
                height: size.height,
                scale: m.scale_factor(),
                primary: is_primary(m, primary.as_ref()),
            }
        })
        .collect())
}

fn paths(files: Option<Vec<tauri_plugin_dialog::FilePath>>) -> Vec<String> {
    files
        .unwrap_or_default()
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[tauri::command]
async fn pick_audio(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .add_filter("Audio", &["wav", "mp3", "m4a", "flac", "ogg", "aiff", "aif"])
        .blocking_pick_file()
        .and_then(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
async fn pick_media(app: AppHandle) -> Vec<String> {
    paths(
        app.dialog()
            .file()
            .add_filter("Media", &["png", "jpg", "jpeg", "gif", "webp", "heic", "mp4", "mov", "m4v", "webm"])
            .blocking_pick_files(),
    )
}

#[tauri::command]
async fn pick_files(
    app: AppHandle,
    title: Option<String>,
    extensions: Option<Vec<String>>,
    multiple: Option<bool>,
) -> Vec<String> {
    let mut dialog = app.dialog().file();
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }
    let extensions: Vec<String> = extensions
        .unwrap_or_default()
        .iter()
        .map(|e| e.trim().trim_start_matches('.').to_string())
        .filter(|e| !e.is_empty())
        .collect();
    if !extensions.is_empty() {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter("Files", &refs);
    }
    if multiple.unwrap_or(false) {
        paths(dialog.blocking_pick_files())
    } else {
        paths(dialog.blocking_pick_file().map(|f| vec![f]))
    }
}

#[tauri::command]
async fn open_output(app: AppHandle, kind: String, display_index: Option<usize>) -> Result<(), String> {
    if !OUTPUT_KINDS.contains(&kind.as_str()) {
        return Err(format!("unknown output: {kind}"));
    }
    open_output_window(&app, &kind, display_index).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn close_output(app: AppHandle, kind: String) -> Result<(), String> {
    if !OUTPUT_KINDS.contains(&kind.as_str()) {
        return Err(format!("unknown output: {kind}"));
    }
    match app.get_webview_window(&kind) {
        Some(window) => window.destroy().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[tauri::command]
fn outputs(app: AppHandle) -> Vec<String> {
    OUTPUT_KINDS
        .iter()
        .filter(|k| app.get_webview_window(k).is_some())
        .map(|k| k.to_string())
        .collect()
}

/// Called by init.js when the top bar is pressed (double click zooms, like a title bar).
#[tauri::command]
fn window_drag(window: tauri::WebviewWindow, double: bool) -> Result<(), String> {
    if double {
        if window.is_maximized().unwrap_or(false) { window.unmaximize() } else { window.maximize() }
    } else {
        window.start_dragging()
    }
    .map_err(|e| e.to_string())
}

fn fail(app: &AppHandle, message: String) {
    app.dialog().message(message).title("Project Live").kind(MessageDialogKind::Error).blocking_show();
    app.exit(1);
}

fn main() {
    // Ctrl-C / kill / terminal closed: still take the core down with us.
    let _ = ctrlc::set_handler(|| {
        kill_core();
        std::process::exit(130);
    });

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            pick_audio,
            pick_media,
            pick_files,
            displays,
            open_output,
            close_output,
            outputs,
            window_drag
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // Wait for the core off the main thread so the app stays responsive.
            std::thread::spawn(move || {
                if let Err(message) = start_core(&handle).and_then(|_| wait_for_core()) {
                    return fail(&handle, message);
                }
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Err(e) = open_operator(&app) {
                        eprintln!("could not open the operator window: {e}");
                        return app.exit(1);
                    }
                    if app.available_monitors().map(|m| m.len() > 1).unwrap_or(false) {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            if let Err(e) = open_output_window(&app, "audience", None).await {
                                eprintln!("could not open the audience window: {e}");
                            }
                        });
                    }
                });
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Project Live");

    app.run(|_app, event| {
        if matches!(event, RunEvent::Exit) {
            kill_core();
        }
    });
}
