//! Sheets and pickers: command palette (⌘K), confirm / prompt dialogs, the song editor,
//! Settings, the Screens popover, toasts, and the file pickers behind every "Add…" button.

use crate::w::*;
use crate::{ADDR, App, TABS, View, pad};
use eframe::egui::{self, Align, Color32, Id, Key, Layout, Margin, RichText, Stroke, Vec2};
use serde_json::{Value, json};

// ---- actions shared by buttons, the palette and shortcuts -----------------------------------

pub fn do_action(app: &mut App, what: &str) {
    let sg = app.view_song().cloned();
    let sid = sg.as_ref().map(|x| s(x, "id").to_string());
    match what {
        "new" => app.editor = Some(Editor::new(None)),
        "edit" => app.editor = sg.as_ref().map(|x| Editor::new(Some(x))),
        "import" => {
            if let Some(paths) = rfd::FileDialog::new().set_title("Import songs").add_filter("Lyrics", &["txt", "xml"]).pick_files() {
                app.send(json!({"type": "song_import", "paths": paths}));
            }
        }
        "delete" => {
            if let Some(x) = &sg {
                app.ask = Some(Ask::confirm(&format!("Delete “{}”?", s(x, "title")), "The song, its recording and its cues are removed.", "Delete", AskAction::DeleteSong(s(x, "id").into())));
            }
        }
        "forget" => {
            if let Some(x) = &sg {
                app.ask = Some(Ask::confirm("Forget the recording?", &format!("The app will no longer recognise “{}” from its music.", s(x, "title")), "Forget", AskAction::Forget(s(x, "id").into())));
            }
        }
        "teach" => {
            if s(&app.st["audio"], "mode") == "record" {
                app.send(json!({"type": "audio_stop"}));
            } else if let Some(id) = sid {
                app.send(json!({"type": "record_start", "song": id}));
            }
        }
        "addpl" => {
            if let Some(id) = sid {
                app.add_to_playlist(json!({"type": "song", "id": id}), None);
            }
        }
        "addmedia" => {
            let exts = ["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "mp4", "mov", "m4v", "webm"];
            if let Some(paths) = rfd::FileDialog::new().set_title("Add images or videos").add_filter("Images and videos", &exts).pick_files() {
                app.send(json!({"type": "media_add", "paths": paths}));
            }
        }
        "addinput" => {
            if let Some(p) = rfd::FileDialog::new().set_title("Play an audio file").add_filter("Audio", &["wav", "mp3", "m4a", "flac", "ogg", "aiff", "aif"]).pick_file() {
                app.send(json!({"type": "input_add", "path": p}));
            }
        }
        "addtimer" => app.ask = Some(Ask::input("New timer", "Name and length, e.g. “Walk-in 5:00”.", "Countdown 5:00", "OK", AskAction::AddTimer)),
        "devices" => app.send(json!({"type": "devices_refresh"})),
        "mediaview" => app.view = View::Media,
        "listen" => app.toggle_listen(),
        "openstage" => app.open_output("stage"),
        _ => {}
    }
}

// ---- ask: confirm or prompt -------------------------------------------------------------------

pub enum AskAction {
    NewPlaylist,
    RenamePlaylist(String, String),
    DeletePlaylist(String),
    Header,
    DeleteSong(String),
    Forget(String),
    AddTimer,
    EditTimer(String),
}

pub struct Ask {
    title: String,
    message: String,
    input: Option<String>,
    ok: String,
    danger: bool,
    action: AskAction,
    focused: bool,
}

impl Ask {
    pub fn input(title: &str, message: &str, value: &str, ok: &str, action: AskAction) -> Self {
        Ask { title: title.into(), message: message.into(), input: Some(value.into()), ok: ok.into(), danger: false, action, focused: false }
    }
    pub fn confirm(title: &str, message: &str, ok: &str, action: AskAction) -> Self {
        Ask { title: title.into(), message: message.into(), input: None, ok: ok.into(), danger: true, action, focused: false }
    }
}

fn run_ask(app: &mut App, a: Ask) {
    let v = a.input.as_deref().map(str::trim).unwrap_or("").to_string();
    match a.action {
        AskAction::NewPlaylist if !v.is_empty() => app.send(json!({"type": "playlist_new", "name": v})),
        AskAction::Header if !v.is_empty() => app.add_to_playlist(json!({"type": "header", "text": v}), None),
        AskAction::RenamePlaylist(id, name) => {
            if v.is_empty() {
                app.ask = Some(Ask::confirm(&format!("Delete “{name}”?"), "", "Delete", AskAction::DeletePlaylist(id)));
            } else {
                app.send(json!({"type": "playlist_rename", "id": id, "name": v}));
            }
        }
        AskAction::DeletePlaylist(id) => app.send(json!({"type": "playlist_delete", "id": id})),
        AskAction::DeleteSong(id) => app.send(json!({"type": "song_delete", "id": id})),
        AskAction::Forget(id) => app.send(json!({"type": "forget", "song": id})),
        AskAction::AddTimer if !v.is_empty() => {
            let (name, secs) = name_and_time(&v);
            app.send(json!({"type": "timer_add", "name": if name.is_empty() { "Countdown".into() } else { name }, "seconds": secs.unwrap_or(300)}));
        }
        AskAction::EditTimer(id) if !v.is_empty() => {
            let (name, secs) = name_and_time(&v);
            app.send(json!({"type": "timer_set", "id": id, "name": name, "seconds": secs}));
        }
        _ => {}
    }
}

// ---- song editor -------------------------------------------------------------------------------

pub struct Editor {
    id: Option<String>,
    title: String,
    artist: String,
    ccli: String,
    key: String,
    bpm: String,
    text: String,
    arrangement: Vec<String>,
}

impl Editor {
    pub fn new(sg: Option<&Value>) -> Self {
        let f = |k: &str| sg.map_or(String::new(), |x| s(x, k).to_string());
        Editor {
            id: sg.map(|x| s(x, "id").to_string()),
            title: f("title"),
            artist: f("artist"),
            ccli: f("ccli"),
            key: f("key"),
            bpm: f("bpm"),
            text: f("text"),
            arrangement: sg.and_then(|x| x["arrangement"].as_array()).map_or(vec![], |a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()),
        }
    }
}

/// [Section] names in the lyrics, first appearance order, no repeats.
pub fn section_names(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for l in text.lines().map(str::trim) {
        if let Some(n) = l.strip_prefix('[').and_then(|x| x.strip_suffix(']')).map(str::trim) {
            if !n.is_empty() && !out.iter().any(|o| o == n) {
                out.push(n.to_string());
            }
        }
    }
    out
}

fn chip(ui: &mut egui::Ui, text: &str, c: Color32, ghost: bool) -> bool {
    let b = egui::Button::new(RichText::new(text).size(11.5).strong().color(if ghost { LABEL } else { Color32::WHITE }))
        .fill(if ghost { Color32::TRANSPARENT } else { c })
        .stroke(Stroke::new(1.0, c))
        .corner_radius(11.0);
    ui.add(b).clicked()
}

// ---- command palette ------------------------------------------------------------------------------

#[derive(Default)]
pub struct Palette {
    q: String,
    sel: usize,
}

#[derive(Clone)]
enum Pal {
    Send(Value),
    Listen,
    Logo,
    PadToggle,
    AutoPad,
    PadKey(&'static str),
    Do(&'static str),
    Settings,
    Screens,
    Tab(&'static str),
    Song(String),
}

fn palette_items(app: &App) -> Vec<(&'static str, String, String, String, Pal)> {
    let a = |label: &str, key: &str, p: Pal| ("Actions", label.to_string(), key.to_string(), String::new(), p);
    let mut out = vec![
        a("Take Preview to Program", "↵", Pal::Send(json!({"type": "take"}))),
        a("Next slide", "→", Pal::Send(json!({"type": "step", "delta": 1}))),
        a("Previous slide", "←", Pal::Send(json!({"type": "step", "delta": -1}))),
        a(if app.listening() { "Stop listening" } else { "Start listening" }, "⌘L", Pal::Listen),
        a("Slides: Manual", "", Pal::Send(json!({"type": "mode", "value": "manual"}))),
        a("Slides: Assist", "", Pal::Send(json!({"type": "mode", "value": "assist"}))),
        a("Slides: Auto", "", Pal::Send(json!({"type": "mode", "value": "auto"}))),
        a("Clear all layers", "⇧Esc", Pal::Send(json!({"type": "clear", "layer": "all"}))),
        a("Fade to black", "B", Pal::Send(json!({"type": "black"}))),
        a("Toggle logo", "L", Pal::Logo),
        a("Toggle drone pad", "P", Pal::PadToggle),
        a("Toggle Auto Pad", "⇧P", Pal::AutoPad),
        a("New song", "⌘N", Pal::Do("new")),
        a("Import songs…", "", Pal::Do("import")),
        a("Add media…", "", Pal::Do("addmedia")),
        a("Show all media", "", Pal::Do("mediaview")),
        a("Screens…", "", Pal::Screens),
        a("Settings", "⌘,", Pal::Settings),
    ];
    for (i, (v, n)) in TABS.iter().enumerate() {
        out.push(a(&format!("Inspector: {n}"), &format!("⌘{}", i + 1), Pal::Tab(v)));
    }
    for x in app.songs() {
        out.push(("Songs", s(x, "title").into(), s(x, "key").into(), s(x, "artist").into(), Pal::Song(s(x, "id").into())));
    }
    for p in app.lib["playlists"]["lists"].as_array().into_iter().flatten() {
        out.push(("Playlists", s(p, "name").into(), String::new(), String::new(), Pal::Send(json!({"type": "playlist_activate", "id": p["id"]}))));
    }
    for k in pad::KEYS {
        let active = if app.pad.key == k { "Active" } else { "" };
        out.push(("Drone Pad", format!("Pad key: {k}"), active.into(), String::new(), Pal::PadKey(k)));
    }
    out
}

fn run_pal(app: &mut App, p: Pal) {
    match p {
        Pal::Send(v) => app.send(v),
        Pal::Listen => app.toggle_listen(),
        Pal::Logo => app.toggle_logo(),
        Pal::PadToggle => app.pad.toggle(),
        Pal::AutoPad => app.toggle_auto_pad(),
        Pal::PadKey(k) => {
            if !app.pad.on {
                app.pad.toggle();
            }
            app.pad.set_key(k);
        }
        Pal::Do(w) => do_action(app, w),
        Pal::Settings => app.settings = Some("screens".into()),
        Pal::Screens => app.screens = true,
        Pal::Tab(t) => app.tab = t.into(),
        Pal::Song(id) => app.select_song(&id),
    }
}

// ---- drawing all of the above -----------------------------------------------------------------------

fn sheet() -> egui::Frame {
    egui::Frame::new().fill(Color32::from_rgba_unmultiplied(17, 17, 17, 240)).stroke(Stroke::new(1.0, SEP2)).corner_radius(12.0).inner_margin(Margin::same(0))
}

pub fn show(app: &mut App, ctx: &egui::Context) {
    palette(app, ctx);
    ask(app, ctx);
    editor(app, ctx);
    settings(app, ctx);
    screens(app, ctx);
    toasts(app, ctx);
}

fn palette(app: &mut App, ctx: &egui::Context) {
    let Some(mut p) = app.palette.take() else { return };
    let items = palette_items(app);
    let q = p.q.trim().to_lowercase();
    let list: Vec<_> = items.into_iter().filter(|it| q.is_empty() || format!("{} {}", it.1, it.3).to_lowercase().contains(&q)).take(60).collect();
    p.sel = p.sel.min(list.len().saturating_sub(1));
    let (down, up, enter) = ctx.input(|i| (i.key_pressed(Key::ArrowDown), i.key_pressed(Key::ArrowUp), i.key_pressed(Key::Enter)));
    if !list.is_empty() {
        if down {
            p.sel = (p.sel + 1) % list.len();
        }
        if up {
            p.sel = (p.sel + list.len() - 1) % list.len();
        }
    }
    let mut run: Option<Pal> = None;
    let modal = egui::Modal::new(Id::unique("palette")).frame(sheet()).show(ctx, |ui| {
        ui.set_width(560.0);
        egui::Frame::new().inner_margin(Margin::symmetric(14, 12)).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(RichText::new("⌕").size(16.0).color(LABEL3));
                let r = ui.add(egui::TextEdit::singleline(&mut p.q).hint_text("Type a command or search songs…").font(egui::FontId::proportional(15.0)).frame(egui::Frame::NONE).desired_width(470.0));
                r.request_focus();
                if r.changed() {
                    p.sel = 0;
                }
                ui.label(RichText::new("esc").monospace().size(10.5).color(LABEL3));
            });
        });
        ui.separator();
        egui::ScrollArea::vertical().max_height(380.0).show(ui, |ui| {
            egui::Frame::new().inner_margin(6).show(ui, |ui| {
                ui.set_width(ui.available_width());
                if list.is_empty() {
                    ui.vertical_centered(|ui| ui.label(RichText::new("No results").color(LABEL3)));
                }
                let mut group = "";
                for (i, (g, label, key, sub_t, act)) in list.iter().enumerate() {
                    if *g != group {
                        group = g;
                        ui.add_space(6.0);
                        ui.label(caps(g));
                    }
                    let sel = i == p.sel;
                    let r = egui::Frame::new().fill(if sel { FILL2 } else { Color32::TRANSPARENT }).corner_radius(6.0).inner_margin(Margin::symmetric(10, 8)).show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(label).color(if sel { LABEL } else { LABEL2 }));
                            if !sub_t.is_empty() {
                                ui.label(sub(sub_t));
                            }
                            if !key.is_empty() {
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| pill(ui, key, FILL, LABEL2));
                            }
                        });
                    });
                    if sel && (down || up) {
                        r.response.scroll_to_me(None);
                    }
                    if ui.interact(r.response.rect, ui.scope_id().with(("pal", i)), egui::Sense::click()).clicked() {
                        run = Some(act.clone());
                    }
                }
            });
        });
    });
    if enter {
        run = list.get(p.sel).map(|x| x.4.clone());
    }
    if let Some(a) = run {
        run_pal(app, a);
    } else if !modal.should_close() {
        app.palette = Some(p);
    }
}

fn ask(app: &mut App, ctx: &egui::Context) {
    let Some(mut a) = app.ask.take() else { return };
    let mut result: Option<bool> = None;
    let modal = egui::Modal::new(Id::unique("ask")).frame(sheet().inner_margin(Margin::same(20))).show(ctx, |ui| {
        ui.set_width(340.0);
        ui.label(RichText::new(&a.title).strong().size(15.0));
        if !a.message.is_empty() {
            ui.label(RichText::new(&a.message).size(12.5).color(LABEL2));
        }
        if let Some(v) = &mut a.input {
            ui.add_space(6.0);
            let r = ui.add(egui::TextEdit::singleline(v).desired_width(f32::INFINITY));
            if !a.focused {
                r.request_focus();
                a.focused = true;
            }
            if r.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                result = Some(true);
            }
        }
        ui.add_space(12.0);
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            let ok = egui::Button::new(RichText::new(&a.ok).color(if a.danger { Color32::WHITE } else { BG })).fill(if a.danger { RED } else { LABEL });
            if ui.add(ok).clicked() {
                result = Some(true);
            }
            if ui.button("Cancel").clicked() {
                result = Some(false);
            }
        });
        if a.input.is_none() && ui.input(|i| i.key_pressed(Key::Enter)) {
            result = Some(true);
        }
    });
    match result {
        Some(true) => run_ask(app, a),
        Some(false) => {}
        None if modal.should_close() => {}
        None => app.ask = Some(a),
    }
}

fn editor(app: &mut App, ctx: &egui::Context) {
    let Some(mut e) = app.editor.take() else { return };
    let mut result: Option<bool> = None;
    let modal = egui::Modal::new(Id::unique("editor")).frame(sheet().inner_margin(Margin::same(20))).show(ctx, |ui| {
        ui.set_width(640.0);
        ui.label(RichText::new(if e.id.is_some() { "Edit Song" } else { "New Song" }).strong().size(15.0));
        ui.label(RichText::new("Put section names in [brackets]. A blank line starts a new slide.").size(12.5).color(LABEL2));
        ui.add_space(8.0);
        let field = |ui: &mut egui::Ui, label: &str, v: &mut String, w: f32, hint: &str| {
            ui.vertical(|ui| {
                ui.label(RichText::new(label).size(11.5).strong().color(LABEL2));
                ui.add(egui::TextEdit::singleline(v).desired_width(w).hint_text(hint));
            });
        };
        ui.horizontal(|ui| {
            field(ui, "Title", &mut e.title, 410.0, "");
            field(ui, "CCLI number", &mut e.ccli, 200.0, "");
        });
        ui.horizontal(|ui| {
            field(ui, "Artist / author", &mut e.artist, 410.0, "");
            field(ui, "Key", &mut e.key, 96.0, "G");
            field(ui, "BPM", &mut e.bpm, 96.0, "72");
        });
        ui.add_space(4.0);
        ui.label(RichText::new("Lyrics").size(11.5).strong().color(LABEL2));
        egui::ScrollArea::vertical().max_height(300.0).show(ui, |ui| {
            ui.add(egui::TextEdit::multiline(&mut e.text).code_editor().desired_width(f32::INFINITY).desired_rows(14).hint_text("[Verse 1]\nFirst line\nSecond line\n\n[Chorus]\n..."));
        });
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new("Arrangement").size(11.5).strong().color(LABEL2));
            ui.label(sub("Click a section to add it. Click a chip to remove it. Empty means the order above."));
        });
        let names = section_names(&e.text);
        egui::Frame::new().fill(BLACK).stroke(Stroke::new(1.0, SEP2)).corner_radius(8.0).inner_margin(6).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal_wrapped(|ui| {
                if names.is_empty() {
                    ui.label(sub("Add [Section] names in the lyrics to arrange them"));
                }
                for n in &names {
                    if chip(ui, &format!("+ {n}"), group_color(n), true) {
                        e.arrangement.push(n.clone());
                    }
                }
            });
        });
        egui::Frame::new().fill(BLACK).stroke(Stroke::new(1.0, SEP2)).corner_radius(8.0).inner_margin(6).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal_wrapped(|ui| {
                if e.arrangement.is_empty() {
                    ui.label(sub("Default order"));
                }
                let mut rm = None;
                for (i, n) in e.arrangement.iter().enumerate() {
                    if chip(ui, &format!("{n}  ✕"), group_color(n), false) {
                        rm = Some(i);
                    }
                }
                if let Some(i) = rm {
                    e.arrangement.remove(i);
                }
            });
        });
        ui.add_space(12.0);
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            if ui.add_enabled(!e.title.trim().is_empty(), egui::Button::new(RichText::new("Save").color(BG)).fill(LABEL)).clicked() {
                result = Some(true);
            }
            if ui.button("Cancel").clicked() {
                result = Some(false);
            }
        });
    });
    match result {
        Some(true) => {
            app.send(json!({"type": "song_save", "id": e.id, "title": e.title, "artist": e.artist, "text": e.text,
                "arrangement": e.arrangement, "ccli": e.ccli, "key": e.key, "bpm": e.bpm}));
            if e.id.is_none() {
                app.pending_title = Some(e.title.trim().to_string());
            }
        }
        Some(false) => {}
        None if modal.should_close() => {}
        None => app.editor = Some(e),
    }
}

fn outputs_ui(app: &mut App, ui: &mut egui::Ui) {
    if app.displays.is_empty() {
        app.displays = displays();
    }
    for (n, (kind, label, desc, active)) in [
        ("audience", "Audience", "lyrics, media, messages", app.show_audience),
        ("stage", "Stage", "for the band", app.show_stage),
    ]
    .into_iter()
    .enumerate()
    {
        egui::Frame::new().fill(RAISED).corner_radius(9.0).inner_margin(10).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.label(RichText::new(label).strong());
                ui.label(sub(desc));
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if ui.small_button(if active { "Close" } else { "Open" }).clicked() {
                        if kind == "audience" {
                            app.show_audience = !app.show_audience;
                        } else {
                            app.show_stage = !app.show_stage;
                        }
                    }
                });
            });
            let cur = app.out_display[n];
            let text = |i: Option<usize>| match i.and_then(|i| app.displays.get(i).map(|d| (i, d))) {
                None => "Automatic (a window here)".to_string(),
                Some((i, d)) => format!("{} · {}×{}{}", d.name, d.size[0], d.size[1], if i == 0 { " (this screen, window)" } else { " (fullscreen)" }),
            };
            let mut pick = None;
            egui::ComboBox::from_id_salt(("outdisp", n)).width(ui.available_width()).selected_text(text(cur)).show_ui(ui, |ui| {
                for i in std::iter::once(None).chain((0..app.displays.len()).map(Some)) {
                    if ui.selectable_label(cur == i, text(i)).clicked() {
                        pick = Some(i);
                    }
                }
            });
            if let Some(i) = pick {
                app.out_display[n] = i;
                // reopen so the window moves to the new display
                if kind == "audience" && app.show_audience {
                    app.show_audience = false;
                    app.reopen = Some(0);
                } else if kind == "stage" && app.show_stage {
                    app.show_stage = false;
                    app.reopen = Some(1);
                }
            }
        });
        ui.add_space(4.0);
    }
    ui.horizontal(|ui| {
        if ui.button("Open Both").clicked() {
            app.show_audience = true;
            app.show_stage = true;
        }
    });
    ui.add_space(4.0);
    ui.horizontal(|ui| {
        ui.label(sub(&format!("{} display{} connected.", app.displays.len(), if app.displays.len() == 1 { "" } else { "s" })));
        if ui.small_button("Refresh").clicked() {
            app.displays = displays();
        }
    });
    ui.label(sub("On a second display the output opens fullscreen. F or a double-click toggles fullscreen."));
}

fn settings(app: &mut App, ctx: &egui::Context) {
    let Some(mut pane) = app.settings.take() else { return };
    let mut done = false;
    let st = app.st.clone();
    let modal = egui::Modal::new(Id::unique("settings")).frame(sheet()).show(ctx, |ui| {
        ui.horizontal_top(|ui| {
            egui::Frame::new().fill(Color32::from_black_alpha(40)).inner_margin(Margin::symmetric(10, 12)).show(ui, |ui| {
                ui.set_width(150.0);
                ui.set_min_height(420.0);
                ui.with_layout(Layout::top_down_justified(Align::LEFT), |ui| {
                    for (v, n) in [("screens", "Screens"), ("ai", "AI"), ("remote", "Remote control"), ("keys", "Shortcuts"), ("about", "About")] {
                        if ui.add(egui::Button::selectable(pane == v, n).frame_when_inactive(false)).clicked() {
                            pane = v.into();
                        }
                    }
                });
            });
            egui::Frame::new().inner_margin(Margin::symmetric(20, 16)).show(ui, |ui| {
                ui.set_width(520.0);
                match pane.as_str() {
                    "ai" => {
                        ui.label(RichText::new("AI").strong().size(15.0));
                        panel(ui, |ui| {
                            prow(ui, "Music match", "", |ui| {
                                if let Some(v) = switch(ui, st["ai"]["music"] == true) {
                                    app.send(json!({"type": "ai", "key": "music", "value": v}));
                                }
                            });
                            prow(ui, "Lyrics (speech model)", "", |ui| {
                                if let Some(v) = switch(ui, st["ai"]["lyrics"] == true) {
                                    app.send(json!({"type": "ai", "key": "lyrics", "value": v}));
                                }
                            });
                            prow(ui, "Model", "", |ui| app.model_combo(ui, "model2", true));
                            prow(ui, "Audio devices", "", |ui| {
                                if ui.small_button("Refresh").clicked() {
                                    app.send(json!({"type": "devices_refresh"}));
                                }
                            });
                        });
                        ui.label(RichText::new("The speech model downloads once, the first time you listen with Lyrics on, then runs on this Mac with no internet.").color(LABEL2));
                        ui.label(RichText::new(format!("Every listening session is saved to {}/sessions: what the AI decided and what you corrected. That is training data for a better model later.", s(&st, "library_path"))).color(LABEL2));
                    }
                    "remote" => {
                        ui.label(RichText::new("Remote control").strong().size(15.0));
                        panel(ui, |ui| {
                            prow(ui, "OSC over the network", "Companion, Stream Deck, TouchOSC, QLab", |ui| {
                                if let Some(v) = switch(ui, st["osc"]["enabled"] == true) {
                                    app.send(json!({"type": "osc", "enabled": v}));
                                }
                            });
                            prow(ui, "UDP port", "", |ui| {
                                if let Some(v) = synced_field(ui, app.bufs.entry("oscport").or_default(), &st["osc"]["port"].to_string(), 80.0, "") {
                                    if let Ok(port) = v.trim().parse::<u16>() {
                                        app.send(json!({"type": "osc", "port": port}));
                                    }
                                }
                            });
                        });
                        ui.label(RichText::new("OSC addresses: /pl/next  /pl/prev  /pl/take  /pl/black  /pl/clear/all  /pl/clear/slide  /pl/mode/auto  /pl/slide 3  /pl/look/Warm  /pl/listen/start  /pl/timer/<id>/start").monospace().size(11.0).color(LABEL2));
                        ui.label(RichText::new(format!("HTTP on this Mac (Stream Deck “Website” action): http://{ADDR}/api/next, /api/prev, /api/take, /api/clear/all, /api/look/Warm, /api/status.")).color(LABEL2));
                    }
                    "keys" => {
                        ui.label(RichText::new("Keyboard shortcuts").strong().size(15.0));
                        egui::Grid::new("keys").num_columns(2).spacing([14.0, 6.0]).show(ui, |ui| {
                            for (k, v) in [
                                ("→  or  Space", "Next slide"), ("←", "Previous slide"), ("Return", "Take (Preview to Program)"), ("1 – 9", "Slide 1–9 of the open song"),
                                ("Esc", "Clear the lyrics"), ("⇧ Esc", "Clear everything"), ("B", "Fade to black"), ("L", "Logo"), ("M", "Stop media"), ("P", "Toggle drone pad"), ("⇧ P", "Toggle Auto Pad"),
                                ("⌘ L", "Listen / stop"), ("⌘ N", "New song"), ("⌘ F", "Search"), ("⌘ K", "Command palette"), ("⌘ 1 – 5", "Inspector tabs"), ("⌘ \\", "Sidebar"), ("⌘ ,", "Settings"),
                            ] {
                                pill(ui, k, FILL2, LABEL);
                                ui.label(v);
                                ui.end_row();
                            }
                        });
                    }
                    "about" => {
                        ui.vertical_centered(|ui| {
                            ui.add_space(20.0);
                            ui.add(egui::Image::new(&app.logo_uri).max_width(300.0));
                            ui.add_space(14.0);
                            ui.label(format!("Version {} · native window", s(&st, "version")));
                            ui.label(RichText::new("Presentation software that follows the band: it hears the song, follows the words and the music, runs the slides and the lights.").color(LABEL2));
                            ui.label(RichText::new(format!("Library: {}", s(&st, "library_path"))).monospace().size(11.0).color(LABEL3));
                        });
                    }
                    _ => {
                        ui.label(RichText::new("Screens").strong().size(15.0));
                        outputs_ui(app, ui);
                    }
                }
            });
        });
        ui.separator();
        egui::Frame::new().inner_margin(Margin::symmetric(16, 10)).show(ui, |ui| {
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.add(egui::Button::new(RichText::new("Done").color(BG)).fill(LABEL)).clicked() {
                    done = true;
                }
            });
        });
    });
    if !done && !modal.should_close() {
        app.settings = Some(pane);
    }
}

fn screens(app: &mut App, ctx: &egui::Context) {
    if !app.screens {
        return;
    }
    let mut open = true;
    egui::Window::new("Screens").open(&mut open).collapsible(false).resizable(false).anchor(egui::Align2::RIGHT_TOP, Vec2::new(-120.0, 56.0)).fixed_size([330.0, 200.0]).show(ctx, |ui| {
        outputs_ui(app, ui);
    });
    app.screens = open;
}

fn toasts(app: &mut App, ctx: &egui::Context) {
    for (i, (text, _, c)) in app.toasts.iter().enumerate() {
        egui::Area::new(Id::unique(("toast", i))).anchor(egui::Align2::CENTER_BOTTOM, Vec2::new(0.0, -100.0 - i as f32 * 44.0)).show(ctx, |ui| {
            egui::Frame::new().fill(Color32::from_rgba_unmultiplied(44, 44, 46, 248)).stroke(Stroke::new(1.0, SEP2)).corner_radius(10.0).inner_margin(Margin::symmetric(14, 9)).show(ui, |ui| {
                ui.horizontal(|ui| {
                    let (r, _) = ui.allocate_exact_size(Vec2::new(3.0, 16.0), egui::Sense::hover());
                    ui.painter().rect_filled(r, 1.5, *c);
                    ui.label(RichText::new(text).size(12.5));
                });
            });
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn section_names_in_order_without_repeats() {
        let t = "[Verse 1]\na\n\n[Chorus]\nb\n[ Verse 1 ]\n[Bridge]\n";
        assert_eq!(section_names(t), vec!["Verse 1", "Chorus", "Bridge"]);
    }
}
