// Project Live desktop shell (Tauri).
// Starts the Python core, then opens the operator window and the output screens.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread::sleep;
use std::time::Duration;

use tauri::{AppHandle, LogicalPosition, Manager, Monitor, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const INIT_JS: &str = include_str!("init.js");
const BACKGROUND: tauri::window::Color = tauri::window::Color(0x0e, 0x10, 0x14, 0xff);

/// The Python core (or, during first-launch setup, `uv sync`).
/// Global so every exit path (quit, signal) can reach it.
static CORE: Mutex<Option<Child>> = Mutex::new(None);
/// Set once the app is quitting, so a dying engine is not reported as an error.
static EXITING: AtomicBool = AtomicBool::new(false);

fn port() -> u16 {
    std::env::var("PL_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8765)
}

/// The folder that holds `core/` (repo or bundled copy), found once at startup by `find_root`.
static ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Where the engine comes from.
enum Engine {
    /// A Project Live repo checkout: run its `.venv` (or `uv run`), like in development.
    Repo(PathBuf),
    /// The engine source bundled inside the app (Contents/Resources/engine).
    /// Its Python environment lives in the app's data folder, created on first launch.
    Bundled(PathBuf),
}

/// Inside the bundled Project Framework workspace, where this app lives.
const APP_DIR: &str = "apps/project-live";

fn is_root(dir: &Path) -> bool {
    dir.join("conductor").join("__main__.py").is_file()
}

/// Where the folder the user picked is remembered between launches.
fn saved_root_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("root.txt"))
}

/// The engine source shipped inside the app bundle, if there is one.
fn bundled_root(app: &AppHandle) -> Option<PathBuf> {
    app.path().resource_dir().ok().map(|d| d.join("engine")).filter(|d| is_root(&d.join(APP_DIR)))
}

/// Where the engine is: `PL_ROOT`, else (dev builds only) the repo this was compiled from,
/// else the copy bundled in the app, else the folder picked last time,
/// else ask the user to pick it (and remember it).
fn find_root(app: &AppHandle) -> Result<Engine, String> {
    let repo = |p: PathBuf| p.canonicalize().map(Engine::Repo).map_err(|e| e.to_string());
    if let Some(p) = std::env::var_os("PL_ROOT").filter(|p| !p.is_empty()).map(PathBuf::from) {
        if is_root(&p) {
            return repo(p);
        }
    }
    if cfg!(debug_assertions) {
        let compiled_from = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."));
        if is_root(&compiled_from) {
            return repo(compiled_from);
        }
    }
    if let Some(bundled) = bundled_root(app) {
        return Ok(Engine::Bundled(bundled));
    }
    if let Some(saved) = saved_root_file(app).and_then(|f| std::fs::read_to_string(f).ok()) {
        let saved = PathBuf::from(saved.trim());
        if is_root(&saved) {
            return repo(saved);
        }
    }

    app.dialog()
        .message("Project Live could not find its engine.\n\nChoose the Project Live folder (the one that contains the conductor folder).")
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
            return repo(picked);
        }
        app.dialog()
            .message(format!("{} is not the Project Live folder (it has no conductor folder). Please choose again.", picked.display()))
            .title("Project Live")
            .kind(MessageDialogKind::Warning)
            .blocking_show();
    }
}

fn start_core(app: &AppHandle) -> Result<(), String> {
    match find_root(app)? {
        Engine::Repo(root) => start_repo_core(app, root),
        Engine::Bundled(root) => start_bundled_core(app, root),
    }
}

fn start_repo_core(app: &AppHandle, root: PathBuf) -> Result<(), String> {
    let _ = ROOT.set(root.clone());
    // Engine output stays on the terminal in dev; engine.log only gets the watchdog's notes.
    if let Ok(logs) = app.path().app_log_dir() {
        let _ = std::fs::create_dir_all(&logs);
        let _ = ENGINE_LOG.set(logs.join("engine.log"));
    }
    set_launcher(move || Ok(repo_command(&root)))?;
    spawn_engine()
}

fn repo_command(root: &Path) -> Command {
    let port = port().to_string();
    let venv_python = root.join(".venv").join("bin").join("python");
    let mut cmd = if venv_python.exists() {
        let mut c = Command::new(venv_python);
        c.args(["-m", "conductor", "--port", &port]);
        c
    } else {
        let mut c = Command::new("uv");
        c.args(["run", "python", "-m", "conductor", "--port", &port]);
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
    cmd.current_dir(root).env("PATH", path).process_group(0);
    cmd
}

/// Builds the engine command; kept so the watchdog can start the engine again the same way.
type Launcher = Box<dyn Fn() -> Result<Command, String> + Send + Sync>;
static LAUNCHER: OnceLock<Launcher> = OnceLock::new();

fn set_launcher(f: impl Fn() -> Result<Command, String> + Send + Sync + 'static) -> Result<(), String> {
    LAUNCHER.set(Box::new(f)).map_err(|_| "The engine was already started".to_string())
}

/// Starts the engine (first start or restart) unless the app is quitting.
fn spawn_engine() -> Result<(), String> {
    let mut cmd = (LAUNCHER.get().ok_or("The engine is not configured")?)()?;
    // The engine watches this process and shuts itself down when the app is gone, however it ended
    // (quit, crash, Ctrl+C in the terminal): it runs in its own process group, so nothing else stops it.
    cmd.env("PL_PARENT_PID", std::process::id().to_string());
    // An engine from the last run may still be closing: give it a moment to free the port.
    for _ in 0..25 {
        if !health_ok() {
            break;
        }
        sleep(Duration::from_millis(200));
    }
    let mut core = CORE.lock().unwrap();
    // Checked under the lock: kill_core sets EXITING before it takes the lock,
    // so a restart can never slip in after the app started quitting.
    if EXITING.load(Ordering::SeqCst) {
        return Ok(());
    }
    *core = Some(cmd.spawn().map_err(|e| format!("Could not start the engine: {e}"))?);
    Ok(())
}

/// Folders the bundled engine uses. The .app itself is never written to.
struct Dirs {
    /// ~/Library/Application Support/com.projectlive.desktop: `venv/` and `python/`.
    data: PathBuf,
    /// ~/Library/Caches/com.projectlive.desktop: uv's download cache and Python bytecode.
    cache: PathBuf,
    /// ~/Library/Logs/com.projectlive.desktop: setup.log and engine.log.
    logs: PathBuf,
}

impl Dirs {
    fn new(app: &AppHandle) -> Result<Self, String> {
        let p = app.path();
        let dirs = Dirs {
            data: p.app_data_dir().map_err(|e| e.to_string())?,
            cache: p.app_cache_dir().map_err(|e| e.to_string())?,
            logs: p.app_log_dir().map_err(|e| e.to_string())?,
        };
        for d in [&dirs.data, &dirs.cache, &dirs.logs] {
            std::fs::create_dir_all(d).map_err(|e| format!("Could not create {}: {e}", d.display()))?;
        }
        Ok(dirs)
    }
    fn venv(&self) -> PathBuf {
        self.data.join("venv")
    }
    /// Records what the venv was built from; when it differs, setup runs again.
    fn marker(&self) -> PathBuf {
        self.venv().join(".project-live-setup")
    }
}

/// The uv binary shipped next to the app's executable (Contents/MacOS/uv).
fn bundled_uv() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let uv = exe.parent().map(|d| d.join("uv")).filter(|p| p.is_file());
    uv.ok_or_else(|| "The app is missing its uv tool (Contents/MacOS/uv).".into())
}

/// Same environment for setup and for the engine: everything uv and Python touch
/// lives in the app's own folders, and nothing from the user's own Python setup leaks in.
fn bundled_env(cmd: &mut Command, root: &Path, dirs: &Dirs) {
    for var in ["VIRTUAL_ENV", "PYTHONHOME", "PYTHONPATH", "CONDA_PREFIX", "UV_PYTHON", "UV_SYSTEM_PYTHON", "UV_OFFLINE"] {
        cmd.env_remove(var);
    }
    if let Ok(v) = std::fs::read_to_string(root.join("python-version")) {
        cmd.env("UV_PYTHON", v.trim());
    }
    cmd.current_dir(root)
        .env("UV_PROJECT_ENVIRONMENT", dirs.venv())
        .env("UV_PYTHON_INSTALL_DIR", dirs.data.join("python"))
        .env("UV_PYTHON_PREFERENCE", "only-managed")
        .env("UV_PYTHON_DOWNLOADS", "automatic")
        .env("UV_CACHE_DIR", dirs.cache.join("uv"))
        .env("UV_NO_CONFIG", "1")
        .env("UV_NO_PROGRESS", "1")
        .env("NO_COLOR", "1")
        .env("PYTHONPYCACHEPREFIX", dirs.cache.join("pycache"))
        .process_group(0);
}

fn setup_stamp(root: &Path) -> Result<String, String> {
    let lock = std::fs::read_to_string(root.join("uv.lock")).map_err(|e| format!("Could not read uv.lock: {e}"))?;
    let python = std::fs::read_to_string(root.join("python-version")).unwrap_or_default();
    let framework = std::fs::read_to_string(root.join("framework-hash")).unwrap_or_default();   // installed, not linked: reinstall when it changes
    Ok(format!("python={}\nframework={}\nsetup=3\n{lock}", python.trim(), framework.trim()))   // setup=2: bump when the setup itself changes
}

fn start_bundled_core(app: &AppHandle, root: PathBuf) -> Result<(), String> {
    let _ = ROOT.set(root.clone());
    let dirs = Dirs::new(app)?;
    let stamp = setup_stamp(&root)?;
    let python = dirs.venv().join("bin").join("python");
    let ready = python.is_file() && std::fs::read_to_string(dirs.marker()).ok().as_deref() == Some(stamp.as_str());
    if !ready {
        show_setup(app);
        run_setup(&root, &dirs)?;
        std::fs::write(dirs.marker(), &stamp).map_err(|e| format!("Could not write the setup marker: {e}"))?;
        setup_status("Starting the engine…", "");
    }

    // A fresh engine.log per app launch; restarts append to it (as does the watchdog).
    let log_path = dirs.logs.join("engine.log");
    std::fs::File::create(&log_path).map_err(|e| format!("Could not create {}: {e}", log_path.display()))?;
    let _ = ENGINE_LOG.set(log_path.clone());
    set_launcher(move || {
        let log = std::fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(&log_path)
            .map_err(|e| format!("Could not open {}: {e}", log_path.display()))?;
        let log_err = log.try_clone().map_err(|e| e.to_string())?;
        let mut cmd = Command::new(&python);
        cmd.args(["-m", "conductor", "--port", &port().to_string()]);
        bundled_env(&mut cmd, &root, &dirs);
        cmd.current_dir(root.join(APP_DIR));                  // the engine runs from the app's folder
        cmd.stdin(Stdio::null()).stdout(log).stderr(log_err);
        Ok(cmd)
    })?;
    spawn_engine()
}

/// `uv sync`: downloads Python and the engine's packages into the app's data folder.
/// Its output goes to setup.log and the last line to the setup window.
fn run_setup(root: &Path, dirs: &Dirs) -> Result<(), String> {
    let log_path = dirs.logs.join("setup.log");
    let mut log = std::fs::File::create(&log_path).map_err(|e| format!("Could not create {}: {e}", log_path.display()))?;
    let mut cmd = Command::new(bundled_uv()?);
    // --no-editable: copy Project Framework into the venv, so the app still works after it is moved
    cmd.args(["sync", "--frozen", "--no-dev", "--all-packages", "--no-install-project", "--no-editable"]);
    bundled_env(&mut cmd, root, dirs);
    cmd.stdin(Stdio::null())
        .stdout(log.try_clone().map_err(|e| e.to_string())?)
        .stderr(Stdio::piped());
    let _ = writeln!(log, "$ uv sync --frozen --no-dev --all-packages --no-install-project --no-editable  (in {})", root.display());
    let mut child = cmd.spawn().map_err(|e| format!("Could not run uv: {e}"))?;
    let stderr = child.stderr.take().unwrap();
    *CORE.lock().unwrap() = Some(child);

    let mut tail: VecDeque<String> = VecDeque::new();
    for line in BufReader::new(stderr).lines().map_while(Result::ok) {
        let _ = writeln!(log, "{line}");
        let text = line.trim();
        if text.is_empty() {
            continue;
        }
        let headline = if text.contains("cpython") || text.contains("Python") {
            "Downloading Python…"
        } else if text.starts_with("Installed") || text.starts_with('+') {
            "Installing…"
        } else {
            "Downloading the engine's packages…"
        };
        setup_status(headline, text);
        if tail.len() == 12 {
            tail.pop_front();
        }
        tail.push_back(text.to_string());
    }
    let status = loop {
        let done = CORE.lock().unwrap().as_mut().map(|c| c.try_wait());
        match done {
            Some(Ok(Some(status))) => break Some(status),
            Some(Ok(None)) => sleep(Duration::from_millis(50)),
            _ => break None, // taken by kill_core: we are quitting
        }
    };
    CORE.lock().unwrap().take();
    match status {
        Some(s) if s.success() => Ok(()),
        _ => Err(format!(
            "Project Live could not finish setting up (it needs the internet the first time).\n\n{}\n\nFull log: {}",
            Vec::from(tail).join("\n"),
            log_path.display()
        )),
    }
}

const SETUP_HTML: &str = include_str!("setup.html");
const SETUP_ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

fn show_setup(app: &AppHandle) {
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        let url = WebviewUrl::CustomProtocol("plsetup://localhost/".parse().unwrap());
        let built = WebviewWindowBuilder::new(&app2, "setup", url)
            .title("Project Live")
            .inner_size(440.0, 300.0)
            .resizable(false)
            .maximizable(false)
            .center()
            .background_color(BACKGROUND)
            .build();
        if let Err(e) = built {
            eprintln!("could not open the setup window: {e}");
        }
    });
    let _ = SETUP_APP.set(app.clone());
}

static SETUP_APP: OnceLock<AppHandle> = OnceLock::new();
static ENGINE_LOG: OnceLock<PathBuf> = OnceLock::new();

fn js_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '<' => out.push_str("\\u003c"),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Updates the setup window, if it is open.
fn setup_status(headline: &str, detail: &str) {
    let Some(window) = SETUP_APP.get().and_then(|a| a.get_webview_window("setup")) else { return };
    let detail: String = detail.chars().take(120).collect();
    let _ = window.eval(format!("window.setStatus && setStatus({}, {})", js_string(headline), js_string(&detail)));
}

fn close_setup(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("setup") {
        let _ = window.destroy();
    }
}

fn kill_core() {
    // First, so the watchdog never mistakes this for a crash and restarts the engine.
    EXITING.store(true, Ordering::SeqCst);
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
    // Generous: the first start after setup compiles every module.
    for _ in 0..600 {
        // our engine first: another one still answering on the port must not count as ours starting
        if core_exited() {
            return Err(match ENGINE_LOG.get() {
                Some(log) => format!("The engine stopped while starting.\n\nLog: {}", log.display()),
                None => "The engine stopped while starting".into(),
            });
        }
        if health_ok() {
            return Ok(());
        }
        sleep(Duration::from_millis(200));
    }
    Err("The engine did not start".into())
}

/// Appends a line to engine.log (and stderr, for dev).
fn engine_log(line: &str) {
    eprintln!("[project-live] {line}");
    let Some(path) = ENGINE_LOG.get() else { return };
    if let Ok(mut f) = std::fs::OpenOptions::new().append(true).create(true).open(path) {
        let _ = writeln!(f, "[project-live {}] {line}", unix_time());
    }
}

fn unix_time() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn last_log_lines(n: usize) -> String {
    let Some(path) = ENGINE_LOG.get() else { return String::new() };
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(n)..].join("\n")
}

/// Sleeps, but wakes early (returning false) when the app starts quitting.
fn sleep_unless_exiting(total: Duration) -> bool {
    let step = Duration::from_millis(100);
    let mut slept = Duration::ZERO;
    while slept < total {
        if EXITING.load(Ordering::SeqCst) {
            return false;
        }
        sleep(step);
        slept += step;
    }
    !EXITING.load(Ordering::SeqCst)
}

/// Keeps the engine alive during a show: when it exits unexpectedly, start it again
/// (same command and environment, no setup) and wait for /health. The windows stay
/// open and reconnect by themselves. Backs off 1 s, 2 s, 5 s, then 10 s; gives up after
/// 5 restarts within 2 minutes.
fn watchdog(app: AppHandle) {
    const WINDOW: Duration = Duration::from_secs(120);
    const MAX_RESTARTS: usize = 5;
    let mut restarts: VecDeque<std::time::Instant> = VecDeque::new();
    loop {
        if !sleep_unless_exiting(Duration::from_millis(250)) {
            return;
        }
        let status = {
            let mut core = CORE.lock().unwrap();
            match core.as_mut().map(|c| c.try_wait()) {
                Some(Ok(Some(status))) => {
                    core.take();
                    status
                }
                _ => continue, // running, or gone because we are quitting
            }
        };
        if EXITING.load(Ordering::SeqCst) {
            return;
        }
        let how = match (status.code(), status.signal()) {
            (Some(code), _) => format!("exit code {code}"),
            (None, Some(sig)) => format!("signal {sig}"),
            _ => "unknown status".into(),
        };

        // Restart (with back-off) until the engine answers /health again.
        loop {
            let now = std::time::Instant::now();
            while restarts.front().is_some_and(|t| now.duration_since(*t) > WINDOW) {
                restarts.pop_front();
            }
            if restarts.len() >= MAX_RESTARTS {
                engine_log(&format!("engine stopped ({how}); {MAX_RESTARTS} restarts within 2 minutes, giving up"));
                let tail = last_log_lines(15);
                return fail(
                    &app,
                    format!(
                        "The Project Live engine keeps stopping ({how}), so it was not restarted again.\n\n{tail}\n\nLog: {}",
                        ENGINE_LOG.get().map(|p| p.display().to_string()).unwrap_or_default()
                    ),
                );
            }
            let delay = [1, 2, 5].get(restarts.len()).copied().unwrap_or(10);
            engine_log(&format!(
                "engine stopped unexpectedly ({how}); restart {} in {delay} s",
                restarts.len() + 1
            ));
            if !sleep_unless_exiting(Duration::from_secs(delay)) {
                return;
            }
            restarts.push_back(std::time::Instant::now());
            let started = spawn_engine().and_then(|_| wait_for_core());
            if EXITING.load(Ordering::SeqCst) {
                return;
            }
            match started {
                Ok(()) => {
                    let pid = CORE.lock().unwrap().as_ref().map(|c| c.id()).unwrap_or(0);
                    engine_log(&format!("engine restarted (pid {pid}) and healthy"));
                    break;
                }
                Err(e) => {
                    // Hung or died while starting: make sure it is gone, then try again.
                    let failed = CORE.lock().unwrap().take();
                    if let Some(mut child) = failed {
                        unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
                        let _ = child.wait();
                    }
                    engine_log(&format!("restart failed: {}", e.lines().next().unwrap_or("")));
                }
            }
        }
    }
}

fn url(route: &str) -> WebviewUrl {
    WebviewUrl::External(format!("http://127.0.0.1:{}{route}", port()).parse().unwrap())
}

fn open_operator(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, "operator", url("/"))
        .title("Project Live")
        .inner_size(1440.0, 900.0)
        .min_inner_size(960.0, 600.0)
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
    if EXITING.load(Ordering::SeqCst) {
        return;
    }
    // The setup window stays open behind the dialog: closing the last window would quit
    // the app before the dialog is shown. `exit` below closes it.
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
        // The first-launch setup window's page (no web server is running yet).
        .register_uri_scheme_protocol("plsetup", |_ctx, request| {
            let (kind, body) = if request.uri().path() == "/icon.png" {
                ("image/png", SETUP_ICON.to_vec())
            } else {
                ("text/html; charset=utf-8", SETUP_HTML.as_bytes().to_vec())
            };
            tauri::http::Response::builder().header("Content-Type", kind).body(body).unwrap()
        })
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
                    close_setup(&app);
                    let watched = app.clone();
                    std::thread::spawn(move || watchdog(watched));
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
            EXITING.store(true, Ordering::SeqCst);
            kill_core();
        }
    });
}
