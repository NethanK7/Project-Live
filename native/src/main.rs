//! Project Live operator window, native (Rust + egui, drawn on the GPU).
//! The Python engine stays the backend: this window sends commands and draws what it is told,
//! over the same WebSocket as the web UI (ui/operator.*), which stays as it is.
//!
//!     cargo run --release            (starts the engine itself if it is not already running)

mod dialogs;
mod doc;
mod insp;
mod net;
mod pad;
mod video;
mod w;

use eframe::egui::{self, Align, Color32, Key, Layout, Margin, RichText, Sense, Stroke, Vec2};
use serde_json::{Value, json};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use w::*;

pub const ADDR: &str = "127.0.0.1:8765";
pub const TABS: [(&str, &str); 5] = [("show", "Show"), ("messages", "Messages"), ("lights", "Lights"), ("pad", "Pad"), ("ai", "AI")];

pub fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64())
}

#[derive(Default)]
struct Model {
    lib: Arc<Value>,
    state: Arc<Value>,
    live: Arc<Value>,
    rgb: Arc<Vec<[u8; 3]>>,
    skew: f64, // local clock minus the engine's clock
    connected: bool,
}

#[derive(Clone, PartialEq)]
pub enum View {
    Song(Option<String>),
    Media,
}

/// Dragged in the sidebar: a playlist row being moved, or a song/media item being added.
#[derive(Clone)]
pub enum Drag {
    Move(usize),
    Add(Value),
}

pub struct App {
    model: Arc<Mutex<Model>>,
    pub net: net::Net,
    engine: Option<Child>,
    // what the engine said, copied at the start of each frame
    pub lib: Arc<Value>,
    pub st: Arc<Value>,
    pub lv: Arc<Value>,
    pub rgb: Arc<Vec<[u8; 3]>>,
    pub skew: f64,
    pub connected: bool,
    // operator preferences (saved between runs)
    pub view: View,
    pub tab: String,
    pub to_preview: bool,
    pub card: f32,
    pub sidebar: bool,
    // window state
    pub query: String,
    pub focus_search: bool,
    pub palette: Option<dialogs::Palette>,
    pub ask: Option<dialogs::Ask>,
    pub editor: Option<dialogs::Editor>,
    pub settings: Option<String>,
    pub screens: bool,
    pub show_audience: bool,
    pub show_stage: bool,
    audience_full: bool,
    stage_full: bool,
    pub displays: Vec<Display>,
    pub out_display: [Option<usize>; 2], // chosen display for audience, stage (None = a window here)
    pub reopen: Option<usize>,            // an output closed this frame to move display: reopen it next frame
    reopen_next: Option<usize>,
    pub toasts: Vec<(String, f64, Color32)>,
    last_log: Option<Value>,
    last_live: String,
    pub pending_title: Option<String>,
    pub bufs: std::collections::HashMap<&'static str, String>,
    pub pad: pad::Pad,
    pub auto_pad: bool,
    pub thumbs: Thumbs,
    pub logo_uri: String,
    tz: i64, // local time offset from UTC, seconds
}

impl App {
    fn new(cc: &eframe::CreationContext) -> Self {
        style(&cc.egui_ctx);
        egui_extras::install_image_loaders(&cc.egui_ctx);
        let saved: Value = cc.storage.and_then(|s| s.get_string("prefs")).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let model = Arc::new(Mutex::new(Model::default()));
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
        // shortcut: starts the engine from this source checkout; a bundled app would ship the engine like desktop/ does.
        let engine = if std::net::TcpStream::connect(ADDR).is_err() {
            use std::os::unix::process::CommandExt;
            // its own process group, so closing the window stops uv *and* the Python engine under it
            Command::new("uv").args(["run", "python", "-m", "core.server"]).current_dir(root).process_group(0).spawn().ok()
        } else {
            None
        };
        let (m1, m2) = (model.clone(), model.clone());
        let (c1, c2) = (cc.egui_ctx.clone(), cc.egui_ctx.clone());
        let net = net::start(
            ADDR,
            move |v| {
                let mut m = m1.lock().unwrap();
                match s(&v, "type") {
                    "library" => m.lib = Arc::new(v),
                    "state" => {
                        m.skew = now() - v["now"].as_f64().unwrap_or(now());
                        m.state = Arc::new(v);
                    }
                    "live" => m.live = Arc::new(v),
                    "lights" => {
                        let rgb = v["rgb"].as_array().map_or(vec![], |a| a.iter().map(|c| [0, 1, 2].map(|i| c[i].as_u64().unwrap_or(0) as u8)).collect());
                        m.rgb = Arc::new(rgb);
                    }
                    _ => return,
                }
                c1.request_repaint(); // egui only redraws when something changed
            },
            move |ok| {
                m2.lock().unwrap().connected = ok;
                c2.request_repaint();
            },
        );
        let f = |k: &str, d: f64| saved[k].as_f64().unwrap_or(d) as f32;
        let view = match s(&saved, "view") {
            "media" => View::Media,
            id if !id.is_empty() => View::Song(Some(id.to_string())),
            _ => View::Song(None),
        };
        // shortcut: the UTC offset is read once at start; a clock-change at night shows the old offset until restart.
        let tz = Command::new("date").arg("+%z").output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).map_or(0, |z| {
            let z = z.trim();
            let sign = if z.starts_with('-') { -1 } else { 1 };
            let n: i64 = z.trim_start_matches(['+', '-']).parse().unwrap_or(0);
            sign * (n / 100 * 3600 + n % 100 * 60)
        });
        App {
            model,
            net,
            engine,
            lib: Arc::default(),
            st: Arc::default(),
            lv: Arc::default(),
            rgb: Arc::default(),
            skew: 0.0,
            connected: false,
            view,
            tab: saved["tab"].as_str().unwrap_or("show").to_string(),
            to_preview: saved["click"] == "preview",
            card: f("zoom", 186.0),
            sidebar: saved["sidebar"].as_bool().unwrap_or(true),
            query: String::new(),
            focus_search: false,
            palette: None,
            ask: None,
            editor: None,
            settings: None,
            screens: false,
            show_audience: false,
            show_stage: false,
            audience_full: false,
            stage_full: false,
            displays: vec![],
            out_display: [None, None],
            reopen: None,
            reopen_next: None,
            toasts: vec![],
            last_log: None,
            last_live: String::new(),
            pending_title: None,
            bufs: Default::default(),
            pad: pad::Pad::new(saved["pad_key"].as_str().unwrap_or("C").to_string(), saved["pad_follow"].as_bool().unwrap_or(true), f("pad_vol", 0.45), f("pad_warmth", 0.45)),
            auto_pad: false,
            thumbs: Thumbs::default(),
            logo_uri: format!("file://{root}/ui/logo.png"),
            tz,
        }
    }

    // ---- engine data -------------------------------------------------------------------
    pub fn send(&self, v: Value) {
        self.net.send(v);
    }

    pub fn songs(&self) -> &[Value] {
        self.lib["songs"].as_array().map_or(&[], |v| v.as_slice())
    }

    pub fn song(&self, id: &str) -> Option<&Value> {
        self.songs().iter().find(|x| s(x, "id") == id)
    }

    pub fn media(&self) -> &[Value] {
        self.lib["media"].as_array().map_or(&[], |v| v.as_slice())
    }

    pub fn active_pl(&self) -> Option<&Value> {
        let lists = self.lib["playlists"]["lists"].as_array()?;
        let active = s(&self.lib["playlists"], "active");
        lists.iter().find(|p| s(p, "id") == active).or(lists.first())
    }

    pub fn view_song(&self) -> Option<&Value> {
        match &self.view {
            View::Song(Some(id)) => self.song(id),
            _ => None,
        }
    }

    pub fn listening(&self) -> bool {
        s(&self.st["audio"], "mode") == "listen"
    }

    /// Seconds left on a timer, counted with the engine's clock.
    pub fn timer_left(&self, t: &Value) -> f64 {
        if t["running"] == true { t["ends_at"].as_f64().unwrap_or(0.0) - (now() - self.skew) } else { t["left"].as_f64().unwrap_or(0.0) }
    }

    // ---- commands ------------------------------------------------------------------------
    pub fn click_slide(&self, song: &str, i: u64, force_live: bool) {
        let kind = if force_live || !self.to_preview { "go" } else { "preview" };
        self.send(json!({"type": kind, "song": song, "slide": i}));
    }

    pub fn select_song(&mut self, id: &str) {
        self.view = View::Song(Some(id.to_string()));
    }

    pub fn toggle_listen(&self) {
        self.send(json!({"type": if self.listening() { "audio_stop" } else { "listen_start" }}));
    }

    pub fn toggle_logo(&self) {
        self.send(json!({"type": "prop", "key": "logo", "value": self.st["props"]["logo"] != true}));
    }

    pub fn add_to_playlist(&self, item: Value, at: Option<usize>) {
        let Some(p) = self.active_pl() else { return };
        let mut items = p["items"].as_array().cloned().unwrap_or_default();
        items.insert(at.unwrap_or(items.len()).min(items.len()), item);
        self.send(json!({"type": "playlist_items", "id": p["id"], "items": items}));
    }

    pub fn set_playlist_items(&self, items: Vec<Value>) {
        if let Some(p) = self.active_pl() {
            self.send(json!({"type": "playlist_items", "id": p["id"], "items": items}));
        }
    }

    /// Opens a native GPU pop-out output window (no browser tabs).
    pub fn open_output(&mut self, kind: &str) {
        match kind {
            "audience" => self.show_audience = true,
            "stage" => self.show_stage = true,
            _ => {}
        }
    }

    /// Where output `i` (0 audience, 1 stage) opens: on a chosen second display it fills that display,
    /// like the Tauri app; on this display (or Automatic) it is a window.
    fn output_place(&self, i: usize) -> (Option<Display>, bool) {
        match self.out_display[i].and_then(|n| self.displays.get(n).map(|d| (n, d))) {
            Some((n, d)) if n > 0 => (Some(d.clone()), true),
            _ => (None, false),
        }
    }

    fn output_windows(&mut self, ctx: &egui::Context) {
        if let Some(i) = self.reopen_next.take() {
            if i == 0 {
                (self.show_audience, self.audience_full) = (true, false);
            } else {
                (self.show_stage, self.stage_full) = (true, false);
            }
        }
        if let Some(i) = self.reopen.take() {
            self.reopen_next = Some(i); // one frame closed, so the old window is really gone
            ctx.request_repaint();
        }
        if self.show_audience {
            let mut open = true;
            let place = self.output_place(0);
            let mut full = self.audience_full || place.1;
            let st = self.st.clone();
            let media = self.media().to_vec();
            let timer = self.timer_text(&st["output"]);
            let logo = self.logo_uri.clone();
            let id = egui::ViewportId::from_hash_of("project_live_audience");
            let builder = egui::ViewportBuilder::default()
                .with_title("Project Live · Audience")
                .with_inner_size([960.0, 540.0])
                .with_min_inner_size([480.0, 270.0]);
            let builder = place.0.map_or(builder.clone(), |d| builder.with_position(d.pos).with_inner_size(d.size).with_fullscreen(true));
            ctx.show_viewport_immediate(id, builder, |ui, _| {
                if ui.ctx().input(|i| i.viewport().close_requested()) {
                    open = false;
                }
                if ui.ctx().input(|i| i.key_pressed(Key::F)) {
                    full = !full;
                    ui.ctx().send_viewport_cmd(egui::ViewportCommand::Fullscreen(full));
                }
                egui::CentralPanel::default().frame(egui::Frame::new().fill(BLACK)).show(ui, |ui| {
                    let r = ui.max_rect();
                    if ui.interact(r, ui.scope_id().with("aud_dbl"), Sense::click()).double_clicked() {
                        full = !full;
                        ui.ctx().send_viewport_cmd(egui::ViewportCommand::Fullscreen(full));
                    }
                    monitor(ui, &st["output"], &media, &mut self.thumbs, r, &logo, timer.clone());
                });
            });
            self.show_audience = open;
            self.audience_full = full;
        }
        if self.show_stage {
            let mut open = true;
            let place = self.output_place(1);
            let mut full = self.stage_full || place.1;
            let st = self.st.clone();
            let lv = self.lv.clone();
            let clock = self.clock();
            let timer = st["stage"]["timer"].as_str().and_then(|id| self.timer_text(&json!({"timer": id})));
            let id = egui::ViewportId::from_hash_of("project_live_stage");
            let builder = egui::ViewportBuilder::default()
                .with_title("Project Live · Stage")
                .with_inner_size([960.0, 540.0])
                .with_min_inner_size([480.0, 270.0]);
            let builder = place.0.map_or(builder.clone(), |d| builder.with_position(d.pos).with_inner_size(d.size).with_fullscreen(true));
            ctx.show_viewport_immediate(id, builder, |ui, _| {
                if ui.ctx().input(|i| i.viewport().close_requested()) {
                    open = false;
                }
                if ui.ctx().input(|i| i.key_pressed(Key::F)) {
                    full = !full;
                    ui.ctx().send_viewport_cmd(egui::ViewportCommand::Fullscreen(full));
                }
                egui::CentralPanel::default().frame(egui::Frame::new().fill(BLACK)).show(ui, |ui| {
                    let r = ui.max_rect();
                    if ui.interact(r, ui.scope_id().with("stg_dbl"), Sense::click()).double_clicked() {
                        full = !full;
                        ui.ctx().send_viewport_cmd(egui::ViewportCommand::Fullscreen(full));
                    }
                    stage_monitor(ui, &st, &lv, &clock, timer.clone());
                });
            });
            self.show_stage = open;
            self.stage_full = full;
        }
    }

    /// The song or live audio key the pad should play: (key, shift, title).
    pub fn pad_target(&self) -> Option<(&'static str, i32, String)> {
        let lv = &self.lv;
        let listen = s(lv, "mode") == "listen";
        let live_key = if listen {
            let lk = s(lv, "live_key");
            if !lk.is_empty() { pad::parse_key(lk, 0) } else { None }
        } else {
            None
        };
        if let Some(sg) = self
            .song(s(&self.st["live"], "song"))
            .or_else(|| if listen { self.song(s(lv, "song")) } else { None })
            .or_else(|| if listen { self.song(s(lv, "lyric_song")) } else { None })
            .or_else(|| self.view_song())
        {
            let shift = if listen && s(lv, "status") == "following" && lv["song"] == sg["id"] { lv["shift"].as_i64().unwrap_or(0) as i32 } else { 0 };
            if let Some(k) = pad::parse_key(s(sg, "key"), shift) {
                return Some((k, shift, s(sg, "title").to_string()));
            }
        }
        live_key.map(|k| (k, 0, "Live audio".to_string()))
    }

    pub fn toggle_auto_pad(&mut self) {
        self.auto_pad = !self.auto_pad;
        if self.auto_pad {
            self.pad.follow = true;
            self.pad.last_auto = None;
            if let Some((k, _, _)) = self.pad_target() {
                self.pad.last_auto = Some(k.to_string());
                self.pad.set_key(k);
                if !self.pad.on {
                    self.pad.toggle();
                }
            }
        } else if self.pad.on {
            self.pad.toggle();
        }
    }

    fn sync_pad_auto(&mut self) {
        if !self.pad.follow && !self.auto_pad {
            return;
        }
        if let Some((k, _, _)) = self.pad_target() {
            if self.pad.last_auto.as_deref() != Some(k) {
                self.pad.last_auto = Some(k.to_string());
                self.pad.set_key(k);
            }
            if self.auto_pad && !self.pad.on {
                self.pad.toggle();
            }
        }
    }

    pub fn toast(&mut self, text: &str, c: Color32) {
        self.toasts.push((text.to_string(), now() + 4.5, c));
    }

    fn clock(&self) -> String {
        let t = (now() as i64 + self.tz).rem_euclid(86_400);
        format!("{:02}:{:02}:{:02}", t / 3600, t / 60 % 60, t % 60)
    }

    fn keys(&mut self, ctx: &egui::Context) {
        if self.palette.is_some() || self.ask.is_some() || self.editor.is_some() || self.settings.is_some() {
            return; // a sheet is open: it handles its own keys
        }
        let (cmd, shift) = ctx.input(|i| (i.modifiers.command, i.modifiers.shift));
        let pressed = |k: Key| ctx.input(|i| i.key_pressed(k));
        if cmd {
            if pressed(Key::K) { self.palette = Some(dialogs::Palette::default()); }
            if pressed(Key::L) { self.toggle_listen(); }
            if pressed(Key::N) { self.editor = Some(dialogs::Editor::new(None)); }
            if pressed(Key::F) { self.sidebar = true; self.focus_search = true; }
            if pressed(Key::Comma) { self.settings = Some("screens".into()); }
            if pressed(Key::Backslash) { self.sidebar = !self.sidebar; }
            for (i, k) in [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5].into_iter().enumerate() {
                if pressed(k) { self.tab = TABS[i].0.into(); }
            }
            return;
        }
        if ctx.egui_wants_keyboard_input() {
            return; // typing in a field
        }
        if pressed(Key::ArrowRight) || pressed(Key::Space) { self.send(json!({"type": "step", "delta": 1})); }
        if pressed(Key::ArrowLeft) { self.send(json!({"type": "step", "delta": -1})); }
        if pressed(Key::Enter) { self.send(json!({"type": "take"})); }
        if pressed(Key::Escape) { self.send(json!({"type": "clear", "layer": if shift { "all" } else { "slide" }})); }
        if pressed(Key::B) { self.send(json!({"type": "black"})); }
        if pressed(Key::L) { self.toggle_logo(); }
        if pressed(Key::M) { self.send(json!({"type": "clear", "layer": "media"})); }
        if pressed(Key::P) { if shift { self.toggle_auto_pad(); } else { self.pad.toggle(); } }
        let nums = [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5, Key::Num6, Key::Num7, Key::Num8, Key::Num9];
        if let Some(sg) = self.view_song() {
            let n = sg["n_slides"].as_u64().unwrap_or(0);
            let id = s(sg, "id").to_string();
            for (i, k) in nums.into_iter().enumerate() {
                if pressed(k) && (i as u64) < n {
                    self.click_slide(&id, i as u64, false);
                }
            }
        }
    }

    // ---- toolbar ---------------------------------------------------------------------------
    fn toolbar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal_centered(|ui| {
            if ui.add(egui::Button::new("◧").frame_when_inactive(false)).on_hover_text("Show or hide the sidebar (⌘\\)").clicked() {
                self.sidebar = !self.sidebar;
            }
            ui.add(egui::Image::new(self.logo_uri.replace("logo.png", "logo-mark.png")).fit_to_exact_size(Vec2::new(20.0, 22.0)));
            ui.label(RichText::new("Project").strong().size(13.5));
            ui.add_space(-6.0);
            ui.label(RichText::new("Live").strong().size(13.5).color(RED));
            if let Some(p) = self.active_pl() {
                ui.label(RichText::new(format!("· {}", s(p, "name"))).monospace().size(11.0).color(LABEL3));
            }
            ui.add_space(20.0);
            ui.label(caps("Slides"));
            if let Some(v) = seg(ui, &[("manual", "Manual"), ("assist", "Assist"), ("auto", "Auto")], s(&self.st, "mode")) {
                self.send(json!({"type": "mode", "value": v}));
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let (dot_c, tip) = if self.connected { (GREEN, "Connected to the engine") } else { (RED, "Engine not connected: reconnecting…") };
                let (r, resp) = ui.allocate_exact_size(Vec2::splat(12.0), Sense::hover());
                ui.painter().circle_filled(r.center(), 4.0, dot_c);
                resp.on_hover_text(tip);
                if ui.add(egui::Button::new("⚙").frame_when_inactive(false)).on_hover_text("Settings (⌘,)").clicked() {
                    self.settings = Some("screens".into());
                }
                if ui.button("Screens").on_hover_text("Audience and stage screens").clicked() {
                    self.screens = !self.screens;
                }
                let (label, fill, fg) = match s(&self.st["audio"], "mode") {
                    "listen" => ("● Listening".to_string(), LABEL, BG),
                    "record" => (format!("● Recording {}", mmss(self.lv["rec_t"].as_f64().unwrap_or(0.0))), RED, Color32::WHITE),
                    _ => ("Listen".to_string(), FILL, LABEL),
                };
                if ui.add(egui::Button::new(RichText::new(label).strong().color(fg)).fill(fill).corner_radius(6.0)).on_hover_text("Start or stop following the band (⌘L)").clicked() {
                    self.toggle_listen();
                }
                let cmdk = egui::Button::new(RichText::new("⌕  Search or run…            ⌘K").color(LABEL3)).fill(BLACK).min_size(Vec2::new(220.0, 26.0));
                if ui.add(cmdk).on_hover_text("Command palette (⌘K)").clicked() {
                    self.palette = Some(dialogs::Palette::default());
                }
            });
        });
    }

    // ---- song position bar -------------------------------------------------------------------
    fn songbar(&mut self, ui: &mut egui::Ui) {
        let (st, lv) = (self.st.clone(), self.lv.clone());
        let listen = s(&lv, "mode") == "listen";
        let sg = self
            .song(s(&st["live"], "song"))
            .or_else(|| if listen { self.song(s(&lv, "song")) } else { None })
            .or_else(|| if listen { self.song(s(&lv, "lyric_song")) } else { None })
            .or_else(|| self.view_song())
            .cloned();
        ui.horizontal_centered(|ui| {
            let Some(sg) = sg.filter(|x| x["n_slides"].as_u64().unwrap_or(0) > 0) else {
                ui.label(sub("No song active"));
                return;
            };
            let id = s(&sg, "id");
            let active = if s(&st["live"], "song") == id {
                st["live"]["slide"].as_u64()
            } else if listen && s(&lv, "lyric_song") == id {
                lv["lyric_slide"].as_u64()
            } else {
                None
            };
            let pre = if s(&st["preview"], "song") == id { st["preview"]["slide"].as_u64() } else { None };
            ui.label(RichText::new(s(&sg, "title")).strong().size(11.5));
            let mut cur_sec = String::new();
            let mut segs = vec![];
            for (si, sec) in sg["sections"].as_array().into_iter().flatten().enumerate() {
                for (j, sl) in sec["slides"].as_array().into_iter().flatten().enumerate() {
                    let i = sl["i"].as_u64().unwrap_or(0);
                    if Some(i) == active {
                        cur_sec = s(sec, "name").to_string();
                    }
                    segs.push((i, group_color(s(sec, "name")), si > 0 && j == 0, s(sec, "name").to_string()));
                }
            }
            if !cur_sec.is_empty() {
                dot(ui, group_color(&cur_sec), 3.5);
                ui.label(RichText::new(&cur_sec).strong().size(11.0).color(LABEL2));
            }
            let following = listen && s(&lv, "status") == "following" && lv["song"] == sg["id"] && lv["dur"].as_f64().unwrap_or(0.0) > 0.0;
            let n = sg["n_slides"].as_u64().unwrap_or(0);
            let mut pos = match active { Some(a) => format!("Slide {} / {n}", a + 1), None => format!("{n} slides") };
            if following {
                pos += &format!(" · {} / {}", mmss(lv["pos"].as_f64().unwrap_or(0.0)), mmss(lv["dur"].as_f64().unwrap_or(0.0)));
            }
            let lk = s(&lv, "live_key");
            let bpm = lv["tempo"].as_u64().unwrap_or(0);
            if listen && !lk.is_empty() {
                pos += &format!(" · {lk}");
            }
            if listen && bpm > 0 {
                pos += &format!(" · {bpm} BPM");
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.label(RichText::new(pos).monospace().size(11.0).color(LABEL2));
                let width = ui.available_width() - 8.0;
                let gaps = segs.iter().filter(|x| x.2).count() as f32 * 4.0;
                let w1 = ((width - gaps) / segs.len().max(1) as f32 - 2.0).max(2.0);
                let (r, _) = ui.allocate_exact_size(Vec2::new(width, 14.0), Sense::hover());
                let mut x = r.left();
                for (i, c, gap, name) in segs {
                    if gap {
                        x += 4.0;
                    }
                    let now = Some(i) == active;
                    let h = if now { 8.0 } else { 5.0 };
                    let seg_r = egui::Rect::from_min_size(egui::pos2(x, r.center().y - h / 2.0), Vec2::new(w1, h));
                    let resp = ui.interact(seg_r.expand2(Vec2::new(0.0, 4.0)), ui.scope_id().with(("seg", i)), Sense::click());
                    let alpha = if now || resp.hovered() { 1.0 } else if Some(i) == pre { 0.75 } else if active.is_some_and(|a| i < a) { 0.6 } else { 0.22 };
                    ui.painter().rect_filled(seg_r, 2.0, c.gamma_multiply(alpha));
                    if Some(i) == pre && !now {
                        ui.painter().rect_stroke(seg_r, 2.0, Stroke::new(1.0, GREEN), egui::StrokeKind::Inside);
                    }
                    if resp.on_hover_text(format!("Slide {} · {name}", i + 1)).clicked() {
                        self.click_slide(id, i, false);
                    }
                    x += w1 + 2.0;
                }
            });
        });
    }

    // ---- sidebar ---------------------------------------------------------------------------------
    fn sidebar_ui(&mut self, ui: &mut egui::Ui) {
        let r = ui.add(egui::TextEdit::singleline(&mut self.query).hint_text("⌕  Search songs and lyrics").desired_width(f32::INFINITY));
        if std::mem::take(&mut self.focus_search) {
            r.request_focus();
        }
        egui::ScrollArea::vertical().show(ui, |ui| {
            ui.with_layout(Layout::top_down_justified(Align::LEFT), |ui| {
                self.playlist_section(ui);
                self.library_section(ui);
                self.media_section(ui);
            })
        });
    }

    fn section_head(ui: &mut egui::Ui, title: &str, buttons: &[(&str, &str)]) -> Option<usize> {
        ui.add_space(10.0);
        let mut out = None;
        ui.horizontal(|ui| {
            ui.label(caps(title));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                for (i, (icon, tip)) in buttons.iter().enumerate().rev() {
                    if ui.add(egui::Button::new(RichText::new(*icon).color(LABEL2)).frame_when_inactive(false).small()).on_hover_text(*tip).clicked() {
                        out = Some(i);
                    }
                }
            });
        });
        out
    }

    fn playlist_section(&mut self, ui: &mut egui::Ui) {
        match Self::section_head(ui, "Playlist", &[("¶", "Add a section header"), ("…", "Rename or delete this playlist"), ("+", "New playlist")]) {
            Some(0) => self.ask = Some(dialogs::Ask::input("Section header", "A divider in the playlist, e.g. “Worship”, “Sermon”.", "Worship", "Add", dialogs::AskAction::Header)),
            Some(1) => {
                if let Some(p) = self.active_pl() {
                    let (id, name) = (s(p, "id").to_string(), s(p, "name").to_string());
                    self.ask = Some(dialogs::Ask::input("Rename playlist", "Clear the name to delete the playlist.", &name, "Save", dialogs::AskAction::RenamePlaylist(id, name.clone())));
                }
            }
            Some(_) => self.ask = Some(dialogs::Ask::input("New playlist", "", "Sunday Service", "Create", dialogs::AskAction::NewPlaylist)),
            None => {}
        }
        let lists = self.lib["playlists"]["lists"].as_array().cloned().unwrap_or_default();
        let active = self.active_pl().cloned();
        egui::ComboBox::from_id_salt("plsel")
            .width(ui.available_width())
            .selected_text(RichText::new(active.as_ref().map_or("", |p| s(p, "name"))).strong())
            .show_ui(ui, |ui| {
                for p in &lists {
                    if ui.selectable_label(active.as_ref().is_some_and(|a| a["id"] == p["id"]), s(p, "name")).clicked() {
                        self.send(json!({"type": "playlist_activate", "id": p["id"]}));
                    }
                }
            });
        let items = active.as_ref().and_then(|p| p["items"].as_array()).cloned().unwrap_or_default();
        let live_song = s(&self.st["live"], "song").to_string();
        let media_on = s(&self.st["media_layer"], "id").to_string();
        let expect = if s(&self.lv, "mode") == "listen" { s(&self.lv, "expect").to_string() } else { String::new() };
        let mut drop_at: Option<(usize, Drag)> = None;
        let mut remove: Option<usize> = None;
        for (i, it) in items.iter().enumerate() {
            let (icon, title, sel, live, badge): (&str, String, bool, bool, Option<(&str, Color32)>) = match s(it, "type") {
                "header" => ("", s(it, "text").to_uppercase(), false, false, None),
                "media" => {
                    let Some(m) = self.media().iter().find(|m| m["id"] == it["id"]) else { continue };
                    let on = s(m, "id") == media_on;
                    (if s(m, "kind") == "video" { "▶" } else { "▣" }, s(m, "name").to_string(), false, on, on.then_some(("On", RED)))
                }
                _ => {
                    let Some(sg) = self.song(s(it, "id")) else { continue };
                    let id = s(sg, "id");
                    let live = id == live_song;
                    let badge = if live { Some(("Live", RED)) } else if id == expect { Some(("Next", ACCENT)) } else { None };
                    ("♪", s(sg, "title").to_string(), self.view == View::Song(Some(id.to_string())), live, badge)
                }
            };
            let (resp, x) = row(ui, icon, &title, sel, live, badge, Some("✕"), s(it, "type") == "header");
            resp.dnd_set_drag_payload(Drag::Move(i));
            if resp.dnd_hover_payload::<Drag>().is_some() {
                let above = ui.input(|inp| inp.pointer.hover_pos()).is_some_and(|pos| pos.y < resp.rect.center().y);
                let y = if above { resp.rect.top() } else { resp.rect.bottom() };
                ui.painter().hline(resp.rect.x_range(), y, Stroke::new(2.0, ACCENT));
                if let Some(p) = resp.dnd_release_payload::<Drag>() {
                    drop_at = Some((if above { i } else { i + 1 }, (*p).clone()));
                }
            }
            if x {
                remove = Some(i);
            } else if resp.clicked() {
                match s(it, "type") {
                    "song" => self.select_song(s(it, "id")),
                    "media" => self.send(json!({"type": "media_play", "id": it["id"]})),
                    _ => {}
                }
            }
        }
        if items.is_empty() {
            let (r, resp) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 40.0), Sense::hover());
            if resp.dnd_hover_payload::<Drag>().is_some() {
                ui.painter().rect_filled(r, 6.0, ACCENT.gamma_multiply(0.18));
            }
            ui.painter().text(r.left_center() + Vec2::new(8.0, 0.0), egui::Align2::LEFT_CENTER, "Drag songs or media here, or press + on a song.", egui::FontId::proportional(11.5), LABEL3);
            if let Some(p) = resp.dnd_release_payload::<Drag>() {
                drop_at = Some((0, (*p).clone()));
            }
        }
        if let Some(i) = remove {
            let mut items = items.clone();
            items.remove(i);
            self.set_playlist_items(items);
        } else if let Some((at, d)) = drop_at {
            self.set_playlist_items(apply_drop(items, at, d));
        }
    }

    fn library_section(&mut self, ui: &mut egui::Ui) {
        match Self::section_head(ui, "Library", &[("⤓", "Import .txt or OpenLyrics files"), ("+", "New song (⌘N)")]) {
            Some(0) => dialogs::do_action(self, "import"),
            Some(_) => self.editor = Some(dialogs::Editor::new(None)),
            None => {}
        }
        let q = self.query.trim().to_lowercase();
        let mut songs: Vec<Value> = self
            .songs()
            .iter()
            .filter(|x| q.is_empty() || [s(x, "title"), s(x, "artist"), s(x, "text")].iter().any(|t| t.to_lowercase().contains(&q)))
            .cloned()
            .collect();
        songs.sort_by_key(|x| s(x, "title").to_lowercase());
        if songs.is_empty() {
            ui.label(sub(if q.is_empty() { "No songs yet. Press + to write one." } else { "No songs match." }));
        }
        for sg in songs {
            let id = s(&sg, "id").to_string();
            let sel = self.view == View::Song(Some(id.clone()));
            let badge = (sg["learned"] == true).then_some(("✦", GREEN));
            let (resp, add) = row(ui, "♪", s(&sg, "title"), sel, false, badge, Some("+"), false);
            resp.dnd_set_drag_payload(Drag::Add(json!({"type": "song", "id": id})));
            if add {
                self.add_to_playlist(json!({"type": "song", "id": id}), None);
            } else if resp.clicked() {
                self.select_song(&id);
            }
        }
    }

    fn media_section(&mut self, ui: &mut egui::Ui) {
        match Self::section_head(ui, "Media", &[("▦", "Show all media"), ("+", "Add images or videos")]) {
            Some(0) => self.view = View::Media,
            Some(_) => dialogs::do_action(self, "addmedia"),
            None => {}
        }
        let media: Vec<Value> = self.media().iter().take(9).cloned().collect();
        if media.is_empty() {
            ui.label(sub("Add images and videos for backgrounds and cues."));
            return;
        }
        let on = s(&self.st["media_layer"], "id").to_string();
        let w1 = (ui.available_width() - 12.0) / 3.0;
        for chunk in media.chunks(3) {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 6.0;
                for m in chunk {
                    let (r, resp) = ui.allocate_exact_size(Vec2::new(w1, w1 * 9.0 / 16.0), Sense::click_and_drag());
                    media_image(ui, &mut self.thumbs, m, r, 5);
                    let ring = if s(m, "id") == on { Some(RED) } else if resp.hovered() { Some(LABEL3) } else { None };
                    if let Some(c) = ring {
                        ui.painter().rect_stroke(r, 5.0, Stroke::new(2.0, c), egui::StrokeKind::Outside);
                    }
                    resp.dnd_set_drag_payload(Drag::Add(json!({"type": "media", "id": m["id"]})));
                    if resp.on_hover_text(s(m, "name")).clicked() {
                        self.send(json!({"type": "media_play", "id": m["id"]}));
                    }
                }
            });
        }
    }

    // ---- dock: audio inputs + status --------------------------------------------------------------
    fn dock(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        let cur = if s(&st["input"], "source") == "file" { format!("file:{}", s(&st["input"], "path")) } else { format!("mic:{}", st["input"]["device"]) };
        let mode = s(&st["audio"], "mode");
        let busy = !mode.is_empty() && mode != "idle";
        let on = !s(&self.lv, "mode").is_empty() && s(&self.lv, "mode") != "idle";
        let level = if on { ((self.lv["level_db"].as_f64().unwrap_or(-90.0) + 60.0) / 60.0).clamp(0.0, 1.0) as f32 } else { 0.0 };
        let clip = on && self.lv["clip"] == true;
        let mut tiles: Vec<(String, String, String, bool, u64)> = vec![];
        for d in st["devices"].as_array().into_iter().flatten() {
            let ch = d["channels"].as_u64().unwrap_or(1);
            tiles.push((format!("mic:{}", d["id"]), if ch > 2 { format!("{ch} INPUTS") } else { "AUDIO IN".into() }, s(d, "name").into(), false, ch));
        }
        for f in st["files"].as_array().into_iter().flatten() {
            let p = f.as_str().unwrap_or("");
            let name = std::path::Path::new(p).file_name().map_or(p.into(), |n| n.to_string_lossy().to_string());
            tiles.push((format!("file:{p}"), "AUDIO FILE".into(), name, true, 0));
        }
        ui.horizontal(|ui| {
            egui::ScrollArea::horizontal().max_width(ui.available_width() - 230.0).show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 10.0;
                    for (key, kind, name, removable, ch) in &tiles {
                        let sel = *key == cur;
                        let state = if !sel { "" } else if busy { if mode == "record" { "REC" } else { "LISTENING" } } else { "ACTIVE" };
                        let ring = if sel && (busy || clip) { RED } else if sel { LABEL } else { SEP };
                        let frame = egui::Frame::new().fill(RAISED).stroke(Stroke::new(1.0, ring)).corner_radius(10.0).inner_margin(Margin::symmetric(10, 7)).show(ui, |ui| {
                            ui.set_width(158.0);
                            ui.set_min_height(52.0);
                            ui.vertical(|ui| {
                            let top = ui.max_rect();
                            ui.label(RichText::new(kind).monospace().size(10.0).color(LABEL3));
                            let t = if clip && sel { format!("{state} · CLIP") } else { state.to_string() };
                            let c = if busy || clip { RED } else { ACCENT };
                            ui.painter().text(egui::pos2(top.right(), top.top() + 7.0), egui::Align2::RIGHT_CENTER, t, egui::FontId::monospace(10.0), c);
                            ui.add(egui::Label::new(RichText::new(name).strong().size(12.5)).truncate());
                            if sel && *ch >= 2 {
                                let cur_ch = st["input"]["channel"].as_u64();
                                ui.add_enabled_ui(!busy, |ui| {
                                    egui::ComboBox::from_id_salt(("ch", key))
                                        .width(150.0)
                                        .selected_text(cur_ch.map_or("Mix of all inputs".into(), |c| format!("Input {} only", c + 1)))
                                        .show_ui(ui, |ui| {
                                            if ui.selectable_label(cur_ch.is_none(), "Mix of all inputs").clicked() {
                                                self.send(json!({"type": "input_select", "source": "mic", "device": st["input"]["device"], "channel": null}));
                                            }
                                            for c in 0..*ch {
                                                if ui.selectable_label(cur_ch == Some(c), format!("Input {} only", c + 1)).clicked() {
                                                    self.send(json!({"type": "input_select", "source": "mic", "device": st["input"]["device"], "channel": c}));
                                                }
                                            }
                                        });
                                });
                            }
                            let (r, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 6.0), Sense::hover());
                            ui.painter().rect_filled(r, 3.0, Color32::from_black_alpha(100));
                            let fill = if sel { level } else { 0.0 };
                            let c = if clip { RED } else if fill > 0.85 { ORANGE } else { GREEN };
                            ui.painter().rect_filled(egui::Rect::from_min_size(r.min, Vec2::new(r.width() * fill, 6.0)), 3.0, c);
                            });
                        });
                        let resp = ui.interact(frame.response.rect, ui.scope_id().with(key), Sense::click());
                        let mut removed = false;
                        if *removable && resp.contains_pointer() {
                            let x = egui::Rect::from_min_size(resp.rect.right_top() + Vec2::new(-22.0, 4.0), Vec2::splat(18.0));
                            if ui.put(x, egui::Button::new("✕").small().frame_when_inactive(false)).clicked() {
                                self.send(json!({"type": "input_remove", "path": &key[5..]}));
                                removed = true;
                            }
                        }
                        if resp.clicked() && !removed {
                            let msg = match key.strip_prefix("file:") {
                                Some(p) => json!({"type": "input_select", "source": "file", "path": p}),
                                None => json!({"type": "input_select", "source": "mic", "device": key[4..].parse::<i64>().unwrap_or(0)}),
                            };
                            self.send(msg);
                        }
                    }
                    let add = egui::Button::new(RichText::new("+  Audio file\nDemo without a band").color(LABEL2)).fill(Color32::TRANSPARENT).min_size(Vec2::new(150.0, 66.0));
                    if ui.add(add).clicked() {
                        dialogs::do_action(self, "addinput");
                    }
                });
            });
            ui.with_layout(Layout::top_down(Align::RIGHT), |ui| {
                ui.spacing_mut().item_spacing.y = 3.0;
                ui.horizontal(|ui| {
                    let (txt, fill, fg) = self.ai_pill();
                    pill(ui, &format!("● {txt}"), fill, fg);
                    let pad_text = if self.pad.on { format!("● Pad · {}", self.pad.key) } else { "● Pad off".into() };
                    let (pf, pc) = if self.pad.on { (PURPLE.gamma_multiply(0.25), hex("#d68fff")) } else { (Color32::TRANSPARENT, LABEL2) };
                    if pill(ui, &pad_text, pf, pc).on_hover_text("Ambient drone pad — click to toggle (P)").clicked() {
                        self.pad.toggle();
                    }
                });
                ui.label(RichText::new(self.clock()).monospace().size(20.0));
                ui.label(RichText::new(format!("v{}", s(&st, "version"))).size(11.0).color(LABEL3));
            });
        });
    }

    fn ai_pill(&self) -> (String, Color32, Color32) {
        let lv = &self.lv;
        let lsong = self.song(s(lv, "lyric_song"));
        let f = s(lv, "mode") == "listen" && s(lv, "status") == "following";
        match s(&self.st["audio"], "mode") {
            "record" => ("Recording".into(), ORANGE.gamma_multiply(0.18), ORANGE),
            "listen" if f => (format!("Following · {}", s(lv, "title")), GREEN.gamma_multiply(0.16), GREEN),
            "listen" if lsong.is_some() => (format!("Following · {}", s(lsong.unwrap(), "title")), GREEN.gamma_multiply(0.16), GREEN),
            "listen" => {
                let t = match s(lv, "status") { "identifying" => "Identifying…", _ => "Waiting for music" };
                (t.into(), ACCENT.gamma_multiply(0.16), hex("#4aa3ff"))
            }
            _ => ("AI idle".into(), Color32::TRANSPARENT, LABEL2),
        }
    }

    fn prefs(&self) -> Value {
        json!({
            "view": match &self.view { View::Media => "media".to_string(), View::Song(id) => id.clone().unwrap_or_default() },
            "tab": self.tab, "click": if self.to_preview { "preview" } else { "live" }, "zoom": self.card, "sidebar": self.sidebar,
            "pad_key": self.pad.key, "pad_follow": self.pad.follow, "pad_vol": self.pad.vol, "pad_warmth": self.pad.warmth,
        })
    }

    /// Things the web UI does whenever new state arrives (onState in the ui/modules/*/index.js files).
    fn after_state(&mut self) {
        // Program moved to another song: open it
        let live = s(&self.st["live"], "song").to_string();
        if live != self.last_live {
            if !live.is_empty() && matches!(self.view, View::Song(_)) {
                self.view = View::Song(Some(live.clone()));
            }
            self.last_live = live;
        }
        if let View::Song(id) = &self.view {
            if !self.songs().is_empty() && id.as_deref().and_then(|i| self.song(i)).is_none() {
                let first = self.active_pl().and_then(|p| p["items"].as_array()?.iter().find(|i| i["type"] == "song").map(|i| s(i, "id").to_string()));
                self.view = View::Song(first.or_else(|| self.songs().first().map(|x| s(x, "id").to_string())));
            }
        }
        // a warning in the activity log pops up as a toast
        let newest = self.st["log"].get(0).cloned();
        if let (Some(prev), Some(n)) = (&self.last_log, &newest) {
            if prev != n && n["kind"] == "warn" {
                let t = s(n, "text").to_string();
                self.toast(&t, ORANGE);
            }
        }
        if newest.is_some() {
            self.last_log = newest;
        }
        // a newly saved song opens once it arrives
        if let Some(t) = self.pending_title.clone() {
            if let Some(id) = self.songs().iter().find(|x| s(x, "title") == t).map(|x| s(x, "id").to_string()) {
                self.pending_title = None;
                self.select_song(&id);
            }
        }
        self.toasts.retain(|t| t.1 > now());
        self.sync_pad_auto();
    }
}

/// Playlist after dropping `d` before position `at`.
pub fn apply_drop(mut items: Vec<Value>, mut at: usize, d: Drag) -> Vec<Value> {
    match d {
        Drag::Move(from) => {
            let it = items.remove(from);
            if from < at {
                at -= 1;
            }
            items.insert(at.min(items.len()), it);
        }
        Drag::Add(item) => items.insert(at.min(items.len()), item),
    }
    items
}

/// A sidebar row: icon, title, an optional badge, and a button shown on hover.
/// Returns the row's response and whether the hover button was clicked.
#[allow(clippy::too_many_arguments)]
fn row(ui: &mut egui::Ui, icon: &str, title: &str, sel: bool, live: bool, badge: Option<(&str, Color32)>, hover_btn: Option<&str>, header: bool) -> (egui::Response, bool) {
    let h = if header { 24.0 } else { 28.0 };
    let (r, resp) = ui.allocate_exact_size(Vec2::new(ui.available_width(), h), Sense::click_and_drag());
    let p = ui.painter().clone();
    if sel {
        p.rect_filled(r, 6.0, FILL2);
        p.rect_stroke(r, 6.0, Stroke::new(1.0, SEP2), egui::StrokeKind::Inside);
    } else if resp.hovered() {
        p.rect_filled(r, 6.0, Color32::from_white_alpha(12));
    }
    if live {
        p.rect_filled(egui::Rect::from_min_size(r.left_top() + Vec2::new(-4.0, 7.0), Vec2::new(3.0, h - 14.0)), 2.0, RED);
    }
    p.text(r.left_center() + Vec2::new(8.0, 0.0), egui::Align2::LEFT_CENTER, icon, egui::FontId::proportional(12.0), LABEL2);
    let tx = if icon.is_empty() { 8.0 } else { 28.0 };
    let (font, color) = if header { (egui::FontId::monospace(10.5), LABEL3) } else { (egui::FontId::proportional(13.0), LABEL) };
    let mut job = egui::text::LayoutJob::simple_singleline(title.to_string(), font, color);
    job.wrap = egui::text::TextWrapping::truncate_at_width(r.width() - tx - 52.0);
    let galley = p.layout_job(job);
    p.galley(egui::pos2(r.left() + tx, r.center().y - galley.size().y / 2.0), galley, color);
    let mut clicked_btn = false;
    if resp.contains_pointer() {
        if let Some(b) = hover_btn {
            let br = egui::Rect::from_center_size(r.right_center() - Vec2::new(14.0, 0.0), Vec2::splat(20.0));
            clicked_btn = ui.put(br, egui::Button::new(RichText::new(b).size(11.0)).frame_when_inactive(false)).clicked();
        }
    } else if let Some((b, c)) = badge {
        let fg = if c == GREEN { GREEN } else { Color32::WHITE };
        let g = p.layout_no_wrap(b.to_uppercase(), egui::FontId::monospace(9.5), fg);
        let br = egui::Rect::from_min_size(r.right_center() - Vec2::new(g.size().x + 18.0, g.size().y / 2.0 + 2.0), g.size() + Vec2::new(10.0, 4.0));
        if c != GREEN {
            p.rect_filled(br, 4.0, c);
        }
        p.galley(br.center() - g.size() / 2.0, g, fg);
    }
    (resp, clicked_btn)
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        {
            // Copy out under the lock (cheap Arc clones), draw without it: the network thread never waits on drawing.
            let m = self.model.lock().unwrap();
            (self.lib, self.st, self.lv, self.rgb, self.skew, self.connected) = (m.lib.clone(), m.state.clone(), m.live.clone(), m.rgb.clone(), m.skew, m.connected);
        }
        self.after_state();
        self.keys(&ctx);
        let bar = |x: i8, y: i8| egui::Frame::new().fill(BG).inner_margin(Margin::symmetric(x, y)).stroke(Stroke::new(1.0, SEP));
        let side = |m: i8| egui::Frame::new().fill(BG).inner_margin(m).stroke(Stroke::new(1.0, SEP));

        egui::Panel::top("toolbar").exact_size(50.0).frame(bar(14, 8)).show(ui, |ui| self.toolbar(ui));
        egui::Panel::top("songbar").exact_size(28.0).frame(bar(14, 2)).show(ui, |ui| self.songbar(ui));
        egui::Panel::bottom("dock").exact_size(90.0).frame(bar(14, 10)).show(ui, |ui| self.dock(ui));
        if self.sidebar {
            egui::Panel::left("sidebar").exact_size(252.0).resizable(false).frame(side(10)).show(ui, |ui| self.sidebar_ui(ui));
        }
        egui::Panel::right("insp").exact_size(316.0).resizable(false).frame(side(12)).show(ui, |ui| self.inspector(ui));
        egui::CentralPanel::default().frame(egui::Frame::new().fill(BLACK)).show(ui, |ui| self.content(ui));

        dialogs::show(self, &ctx);
        self.thumbs.videos.prune(); // stop decoding videos that left every screen
        self.output_windows(&ctx);
        // the clock and timers tick even when nothing else changes
        ctx.request_repaint_after(std::time::Duration::from_millis(250));
    }

    fn save(&mut self, storage: &mut dyn eframe::Storage) {
        storage.set_string("prefs", self.prefs().to_string());
    }

    fn on_exit(&mut self) {
        // We started the engine, so we stop it: politely, then for sure.
        // shortcut: if this window is force-killed the engine keeps running; the next start reuses it (port 8765 answers).
        if let Some(mut c) = self.engine.take() {
            let group = format!("-{}", c.id());
            let _ = Command::new("kill").args(["-TERM", &group]).status();
            for _ in 0..20 {
                if matches!(c.try_wait(), Ok(Some(_))) {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            let _ = Command::new("kill").args(["-KILL", &group]).status();
        }
    }
}

fn main() -> eframe::Result {
    let opts = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_title("Project Live").with_inner_size([1500.0, 940.0]).with_min_inner_size([1150.0, 720.0]),
        ..Default::default()
    };
    eframe::run_native("Project Live", opts, Box::new(|cc| Ok(Box::new(App::new(cc)))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlist_drops_reorder_like_the_web_ui() {
        let items: Vec<Value> = (0..4).map(|i| json!(i)).collect();
        assert_eq!(apply_drop(items.clone(), 3, Drag::Move(0)), vec![json!(1), json!(2), json!(0), json!(3)]);
        assert_eq!(apply_drop(items.clone(), 0, Drag::Move(3)), vec![json!(3), json!(0), json!(1), json!(2)]);
        assert_eq!(apply_drop(items, 2, Drag::Add(json!("x"))), vec![json!(0), json!(1), json!("x"), json!(2), json!(3)]);
    }
}
