// Project Live desktop shell (Tauri).
// Starts the Python core, then opens the operator window and the output screens.
// Same behaviour as the Electron shell in ../app/main.js.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::thread::sleep;
use std::time::Duration;

use tauri::{AppHandle, LogicalPosition, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const INIT_JS: &str = include_str!("init.js");
const BACKGROUND: tauri::window::Color = tauri::window::Color(0x0e, 0x10, 0x14, 0xff);

/// The Python core. Global so every exit path (quit, signal) can reach it.
static CORE: Mutex<Option<Child>> = Mutex::new(None);

fn port() -> u16 {
    std::env::var("PL_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8765)
}

/// The repo folder that holds `core/`: `PL_ROOT` if set, else where this was compiled from.
fn root() -> PathBuf {
    match std::env::var_os("PL_ROOT") {
        Some(p) if !p.is_empty() => PathBuf::from(p),
        _ => PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../..")),
    }
}

fn start_core() -> Result<(), String> {
    let root = root().canonicalize().map_err(|e| format!("Project folder not found ({}): {e}", root().display()))?;
    if !root.join("core").join("server.py").exists() {
        return Err(format!("{} is not the Project Live folder. Set PL_ROOT to it.", root.display()));
    }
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
    let path = format!("{}:/opt/homebrew/bin:/usr/local/bin", std::env::var("PATH").unwrap_or_default());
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

/// Audience goes fullscreen on the first external display, stage on the second.
/// Without that display it is a normal window.
fn open_output_window(app: &AppHandle, kind: &str) -> tauri::Result<()> {
    if let Some(existing) = app.get_webview_window(kind) {
        return existing.set_focus();
    }
    let primary = app.primary_monitor()?.map(|m| *m.position());
    let external: Vec<_> = app
        .available_monitors()?
        .into_iter()
        .filter(|m| Some(*m.position()) != primary)
        .collect();
    let target = if kind == "audience" { external.first() } else { external.get(1) };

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
async fn open_output(app: AppHandle, kind: String) -> Result<(), String> {
    if kind != "audience" && kind != "stage" {
        return Ok(());
    }
    open_output_window(&app, &kind).map_err(|e| e.to_string())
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
        .invoke_handler(tauri::generate_handler![pick_audio, open_output, window_drag])
        .setup(|app| {
            let handle = app.handle().clone();
            // Wait for the core off the main thread so the app stays responsive.
            std::thread::spawn(move || {
                if let Err(message) = start_core().and_then(|_| wait_for_core()) {
                    return fail(&handle, message);
                }
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Err(e) = open_operator(&app) {
                        eprintln!("could not open the operator window: {e}");
                        return app.exit(1);
                    }
                    if app.available_monitors().map(|m| m.len() > 1).unwrap_or(false) {
                        if let Err(e) = open_output_window(&app, "audience") {
                            eprintln!("could not open the audience window: {e}");
                        }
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
