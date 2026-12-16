//! Inspector (right column): Show, Messages, Lights, Pad and AI tabs, as in the web UI.

use crate::w::*;
use crate::{App, TABS, dialogs, pad};
use eframe::egui::{self, Align, Align2, Color32, FontId, Key, Layout, RichText, Sense, Stroke, StrokeKind, Vec2};
use serde_json::{Value, json};

const COLORS: [&str; 5] = ["#ffffff", "#fff3c4", "#cfe8ff", "#ffd1dc", "#111111"];
const PRESETS: [(&str, &str); 5] = [("aurora", "Aurora"), ("sunset", "Sunset"), ("deep", "Deep"), ("forest", "Forest"), ("none", "Black")];
const QUICK: [&str; 3] = ["Welcome! We’re glad you’re here", "Please silence your phones", "The service will begin shortly"];

impl App {
    pub fn inspector(&mut self, ui: &mut egui::Ui) {
        let cur = self.tab.clone();
        ui.scope(|ui| {
            ui.spacing_mut().button_padding = Vec2::new(6.0, 3.0);
            if let Some(v) = seg(ui, &TABS, &cur) {
                self.tab = v;
            }
        });
        ui.separator();
        egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| match cur.as_str() {
            "messages" => self.insp_messages(ui),
            "lights" => self.insp_lights(ui),
            "pad" => self.insp_pad(ui),
            "ai" => self.insp_ai(ui),
            _ => self.insp_show(ui),
        });
    }

    fn theme(&self, key: &str, v: Value) {
        self.send(json!({"type": "theme", "key": key, "value": v}));
    }

    // ---- Show ---------------------------------------------------------------------------
    fn insp_show(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        let t = &st["theme"];
        let media: Vec<Value> = self.media().to_vec();
        box_title(ui, "Theme", None);
        panel(ui, |ui| {
            ui.label("Background");
            ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing = Vec2::splat(7.0);
                for (v, name) in PRESETS {
                    let (r, resp) = ui.allocate_exact_size(Vec2::new(40.0, 24.0), Sense::click());
                    paint_preset(&ui.painter_at(r), r, v);
                    swatch_ring(ui, r, s(t, "bg") == v, resp.hovered());
                    if resp.on_hover_text(name).clicked() {
                        self.theme("bg", json!(v));
                    }
                }
                for m in &media {
                    let v = format!("media:{}", s(m, "id"));
                    let (r, resp) = ui.allocate_exact_size(Vec2::new(40.0, 24.0), Sense::click());
                    media_image(ui, &mut self.thumbs, m, r, 6);
                    swatch_ring(ui, r, s(t, "bg") == v, resp.hovered());
                    if resp.on_hover_text(s(m, "name")).clicked() {
                        self.theme("bg", json!(v));
                    }
                }
                if ui.add(egui::Button::new("+").min_size(Vec2::new(40.0, 24.0))).on_hover_text("Add an image or video background").clicked() {
                    dialogs::do_action(self, "addmedia");
                }
            });
            ui.separator();
            prow(ui, "Font", "", |ui| {
                let fonts = [("system", "SF Pro"), ("serif", "New York"), ("rounded", "SF Rounded"), ("condensed", "Condensed"), ("mono", "SF Mono")];
                let cur = fonts.iter().find(|f| f.0 == s(t, "font")).map_or("SF Pro", |f| f.1);
                egui::ComboBox::from_id_salt("font").width(140.0).selected_text(cur).show_ui(ui, |ui| {
                    for (v, n) in fonts {
                        if ui.selectable_label(s(t, "font") == v, n).clicked() {
                            self.theme("font", json!(v));
                        }
                    }
                });
            });
            prow(ui, "Size", "", |ui| {
                if let Some(v) = seg(ui, &[("s", "S"), ("m", "M"), ("l", "L"), ("xl", "XL")], s(t, "size")) {
                    self.theme("size", json!(v));
                }
            });
            prow(ui, "Position", "", |ui| {
                if let Some(v) = seg(ui, &[("top", "Top"), ("center", "Centre"), ("lower", "Lower third")], s(t, "align")) {
                    self.theme("align", json!(v));
                }
            });
            prow(ui, "Colour", "", |ui| {
                for c in COLORS.iter().rev() {
                    let (r, resp) = ui.allocate_exact_size(Vec2::splat(22.0), Sense::click());
                    ui.painter().circle_filled(r.center(), 10.0, hex(c));
                    ui.painter().circle_stroke(r.center(), 10.0, Stroke::new(0.5, Color32::from_white_alpha(80)));
                    if s(t, "color") == *c {
                        ui.painter().circle_stroke(r.center(), 12.5, Stroke::new(1.5, ACCENT));
                    }
                    if resp.clicked() {
                        self.theme("color", json!(c));
                    }
                }
            });
            prow(ui, "Shadow", "", |ui| {
                if let Some(v) = switch(ui, t["shadow"] == true) {
                    self.theme("shadow", json!(v));
                }
            });
            prow(ui, "All caps", "", |ui| {
                if let Some(v) = switch(ui, t["caps"] == true) {
                    self.theme("caps", json!(v));
                }
            });
            prow(ui, "Transition", "", |ui| {
                if let Some(v) = seg(ui, &[("fade", "Fade"), ("cut", "Cut")], s(t, "transition")) {
                    self.theme("transition", json!(v));
                }
            });
        });
        box_title(ui, "Media layer", None);
        panel(ui, |ui| {
            let ml = st["media_layer"].get("id").and_then(|id| media.iter().find(|m| m["id"] == *id));
            let name = ml.map_or("Nothing playing".to_string(), |m| s(m, "name").to_string());
            prow(ui, &name, "", |ui| {
                if ml.is_some() {
                    if ui.small_button("Stop").clicked() {
                        self.send(json!({"type": "clear", "layer": "media"}));
                    }
                } else if ui.small_button("Browse").clicked() {
                    self.view = crate::View::Media;
                }
            });
        });
        if box_title(ui, "Stage display", Some("Open")) {
            self.open_output("stage");
        }
        panel(ui, |ui| {
            for (k, n) in [("next", "Next slide"), ("clock", "Clock"), ("section", "Section name"), ("ai", "AI status")] {
                prow(ui, n, "", |ui| {
                    if let Some(v) = switch(ui, st["stage"][k] == true) {
                        self.send(json!({"type": "stage", "key": k, "value": v}));
                    }
                });
            }
            prow(ui, "Timer", "", |ui| self.timer_combo(ui, "stagetimer", &st["stage"]["timer"], "stage"));
        });
    }

    fn timer_combo(&self, ui: &mut egui::Ui, id: &str, cur: &Value, target: &str) {
        let timers = self.st["timers"].as_array().cloned().unwrap_or_default();
        let name = timers.iter().find(|x| x["id"] == *cur).map_or("None", |x| s(x, "name"));
        egui::ComboBox::from_id_salt(id).width(140.0).selected_text(name).show_ui(ui, |ui| {
            if ui.selectable_label(cur.is_null(), "None").clicked() {
                self.send(json!({"type": target, "key": "timer", "value": null}));
            }
            for x in &timers {
                if ui.selectable_label(x["id"] == *cur, s(x, "name")).clicked() {
                    self.send(json!({"type": target, "key": "timer", "value": x["id"]}));
                }
            }
        });
    }

    // ---- Messages -------------------------------------------------------------------------
    fn insp_messages(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        box_title(ui, "Audience message", None);
        panel(ui, |ui| {
            let buf = self.bufs.entry("msg").or_default();
            if let Some(text) = synced_field(ui, buf, s(&st["message"], "text"), ui.available_width(), "Type a message for the screen") {
                let enter = ui.input(|i| i.key_pressed(Key::Enter));
                self.send(if enter { json!({"type": "message", "text": text, "on": true}) } else { json!({"type": "message", "text": text}) });
            }
            ui.horizontal(|ui| {
                let on = st["message"]["on"] == true;
                if ui.add(egui::Button::new(RichText::new(if on { "Hide" } else { "Show" }).color(if on { BG } else { LABEL })).fill(if on { LABEL } else { FILL })).clicked() {
                    let text = self.bufs.get("msg").cloned().unwrap_or_default();
                    self.send(json!({"type": "message", "text": text, "on": !on}));
                }
                ui.label(sub("Shown over everything"));
            });
            ui.horizontal_wrapped(|ui| {
                for q in QUICK {
                    if ui.add(egui::Button::new(RichText::new(q).size(11.5)).fill(Color32::TRANSPARENT).corner_radius(11.0)).clicked() {
                        self.send(json!({"type": "message", "text": q, "on": true}));
                    }
                }
            });
        });
        box_title(ui, "Stage message", None);
        panel(ui, |ui| {
            let buf = self.bufs.entry("stage").or_default();
            if let Some(text) = synced_field(ui, buf, s(&st["stage_message"], "text"), ui.available_width(), "Only the band sees this") {
                let enter = ui.input(|i| i.key_pressed(Key::Enter));
                self.send(if enter { json!({"type": "message", "stage": true, "text": text, "on": true}) } else { json!({"type": "message", "stage": true, "text": text}) });
            }
            let on = st["stage_message"]["on"] == true;
            if ui.add(egui::Button::new(RichText::new(if on { "Hide" } else { "Show on stage" }).color(if on { BG } else { LABEL })).fill(if on { LABEL } else { FILL })).clicked() {
                let text = self.bufs.get("stage").cloned().unwrap_or_default();
                self.send(json!({"type": "message", "stage": true, "text": text, "on": !on}));
            }
        });
        if box_title(ui, "Timers", Some("+ Timer")) {
            dialogs::do_action(self, "addtimer");
        }
        panel(ui, |ui| {
            let timers = st["timers"].as_array().cloned().unwrap_or_default();
            if timers.is_empty() {
                ui.label(sub("No timers"));
            }
            for (n, t) in timers.iter().enumerate() {
                if n > 0 {
                    ui.separator();
                }
                let id = t["id"].clone();
                let left = self.timer_left(t);
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(RichText::new(s(t, "name")).strong());
                        ui.label(sub(&format!("{} countdown", mmss(t["duration"].as_f64().unwrap_or(0.0)))));
                    });
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        ui.label(RichText::new(mmss(left)).monospace().size(22.0).color(if left < 0.0 { RED } else { LABEL }));
                    });
                });
                ui.horizontal(|ui| {
                    let running = t["running"] == true;
                    if ui.small_button(if running { "⏸" } else { "▶" }).on_hover_text(if running { "Pause" } else { "Start" }).clicked() {
                        self.send(json!({"type": "timer", "id": id, "cmd": if running { "pause" } else { "start" }}));
                    }
                    if ui.small_button("↺").on_hover_text("Reset").clicked() {
                        self.send(json!({"type": "timer", "id": id, "cmd": "reset"}));
                    }
                    if ui.small_button("Edit").on_hover_text("Rename or change the time").clicked() {
                        let v = format!("{} {}", s(t, "name"), mmss(t["duration"].as_f64().unwrap_or(0.0)));
                        self.ask = Some(dialogs::Ask::input("Edit timer", "Name and length, e.g. “Sermon 30:00”.", &v, "OK", dialogs::AskAction::EditTimer(s(t, "id").into())));
                    }
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        if ui.small_button("🗑").on_hover_text("Delete").clicked() {
                            self.send(json!({"type": "timer_delete", "id": id}));
                        }
                        let mut stage = st["stage"]["timer"] == id;
                        if ui.checkbox(&mut stage, "Stage").changed() {
                            self.send(json!({"type": "stage", "key": "timer", "value": if stage { id.clone() } else { Value::Null }}));
                        }
                        let mut screen = st["props"]["timer"] == id;
                        if ui.checkbox(&mut screen, "Screen").changed() {
                            self.send(json!({"type": "prop", "key": "timer", "value": if screen { id.clone() } else { Value::Null }}));
                        }
                    });
                });
            }
        });
    }

    // ---- Lights ---------------------------------------------------------------------------
    fn insp_lights(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        let g = &st["lighting"];
        if g.is_null() {
            ui.label(sub("Lighting is not available"));
            return;
        }
        let o = &g["output"];
        let proto = s(o, "protocol");
        ui.add_space(12.0);
        ui.horizontal(|ui| {
            ui.label(caps("Stage"));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let (t, f, c) = if proto == "off" {
                    ("Preview only".to_string(), Color32::TRANSPARENT, LABEL2)
                } else if !s(g, "error").is_empty() {
                    ("Error".into(), ORANGE.gamma_multiply(0.16), ORANGE)
                } else {
                    (format!("{} live", if proto == "artnet" { "Art-Net" } else { "sACN" }), GREEN.gamma_multiply(0.16), GREEN)
                };
                pill(ui, &t, f, c);
            });
        });
        // virtual rig
        let count = g["fixtures"].as_u64().or(g["rig"]["count"].as_u64()).unwrap_or(8) as usize;
        egui::Frame::new().fill(BLACK).stroke(Stroke::new(1.0, SEP)).corner_radius(10.0).inner_margin(14).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing = Vec2::splat(8.0);
                for i in 0..count {
                    // the engine only sends colours when they change: until then use the ones in the state (as the web UI does)
                    let c = self.rgb.get(i).copied().unwrap_or_else(|| [0, 1, 2].map(|k| g["rgb"][i][k].as_u64().unwrap_or(0) as u8));
                    let col = Color32::from_rgb(c[0], c[1], c[2]);
                    let lum = (c[0] as f32 + c[1] as f32 + c[2] as f32) / 765.0;
                    let (r, _) = ui.allocate_exact_size(Vec2::splat(26.0), Sense::hover());
                    for k in 0..6 {
                        ui.painter().circle_filled(r.center(), 13.0 + k as f32 * 2.0 * lum, col.gamma_multiply(0.08 * lum));
                    }
                    ui.painter().circle_filled(r.center(), 12.0, col);
                    ui.painter().circle_filled(r.center(), 12.0 * lum * 0.35, Color32::from_white_alpha((lum * 200.0) as u8));
                    ui.painter().circle_stroke(r.center(), 12.5, Stroke::new(1.5, hex("#2b2b2e")));
                }
            });
        });
        ui.add_space(8.0);
        ui.horizontal(|ui| {
            let bo = g["blackout"].as_bool().unwrap_or(false);
            let w = (ui.available_width() - 8.0) / 2.0;
            if ui.add(egui::Button::new(RichText::new(if bo { "Blackout on" } else { "Blackout" }).color(if bo { Color32::WHITE } else { LABEL }))
                .fill(if bo { RED } else { FILL }).min_size(Vec2::new(w, 26.0))).on_hover_text("All lights off now").clicked() {
                self.send(json!({"type": "light_set", "key": "blackout", "value": !bo}));
            }
            if ui.add(egui::Button::new("Flash").fill(FILL).min_size(Vec2::new(w, 26.0))).on_hover_text("Hit the lights (max 3 a second)").clicked() {
                self.send(json!({"type": "light_set", "key": "flash", "value": true}));
            }
        });
        box_title(ui, "Looks", None);
        let looks = g["looks"].as_array().cloned().unwrap_or_default();
        let lw = (ui.available_width() - 14.0) / 3.0;
        for chunk in looks.chunks(3) {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 7.0;
                for l in chunk {
                    let name = s(l, "name");
                    let (r, resp) = ui.allocate_exact_size(Vec2::new(lw, 46.0), Sense::click());
                    let cols: Vec<Color32> = l["colors"].as_array().into_iter().flatten().filter_map(Value::as_str).map(hex).collect();
                    let (a, b) = if l["level"].as_f64() == Some(0.0) { (BLACK, BLACK) } else { (cols[0], *cols.last().unwrap_or(&cols[0])) };
                    let mut mesh = egui::Mesh::default();
                    for (pt, c) in [(r.left_top(), a), (r.right_top(), a.lerp_to_gamma(b, 0.5)), (r.right_bottom(), b), (r.left_bottom(), a.lerp_to_gamma(b, 0.5))] {
                        mesh.colored_vertex(pt, c);
                    }
                    mesh.add_triangle(0, 1, 2);
                    mesh.add_triangle(0, 2, 3);
                    ui.painter_at(r).add(mesh);
                    ui.painter().text(r.left_bottom() + Vec2::new(9.0, -7.0), Align2::LEFT_BOTTOM, name, FontId::proportional(11.5), Color32::WHITE);
                    let sel = s(g, "look") == name;
                    ui.painter().rect_stroke(r, 9.0, Stroke::new(if sel { 2.0 } else { 0.5 }, if sel { Color32::WHITE } else { Color32::from_white_alpha(40) }), StrokeKind::Outside);
                    if resp.clicked() {
                        self.send(json!({"type": "light_look", "name": name}));
                    }
                }
            });
        }
        box_title(ui, "Levels", None);
        panel(ui, |ui| {
            if let Some(v) = pct_slider(ui, "Master", g["master"].as_f64().unwrap_or(1.0) as f32) {
                self.send(json!({"type": "light_set", "key": "master", "value": v}));
            }
            if let Some(v) = pct_slider(ui, "Music", g["reactive"].as_f64().unwrap_or(0.5) as f32) {
                self.send(json!({"type": "light_set", "key": "reactive", "value": v}));
            }
        });
        box_title(ui, "Follow the song", None);
        panel(ui, |ui| {
            prow(ui, "Change look per section", "", |ui| {
                if let Some(v) = switch(ui, g["follow"] == true) {
                    self.send(json!({"type": "light_set", "key": "follow", "value": v}));
                }
            });
            for (k, n) in [("verse", "Verse"), ("chorus", "Chorus"), ("bridge", "Bridge"), ("other", "Other")] {
                ui.horizontal(|ui| {
                    ui.set_min_height(30.0);
                    let (r, _) = ui.allocate_exact_size(Vec2::splat(9.0), Sense::hover());
                    ui.painter().rect_filled(r, 3.0, group_color(n));
                    ui.label(n);
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        egui::ComboBox::from_id_salt(("map", k)).width(130.0).selected_text(s(&g["map"], k)).show_ui(ui, |ui| {
                            for l in &looks {
                                if ui.selectable_label(g["map"][k] == l["name"], s(l, "name")).clicked() {
                                    self.send(json!({"type": "light_set", "key": "map", "value": {"kind": k, "look": l["name"]}}));
                                }
                            }
                        });
                    });
                });
            }
        });
        box_title(ui, "DMX output", None);
        panel(ui, |ui| {
            prow(ui, "Protocol", "", |ui| {
                if let Some(v) = seg(ui, &[("off", "Off"), ("artnet", "Art-Net"), ("sacn", "sACN")], proto) {
                    let mut out = o.clone();
                    out["protocol"] = json!(v);
                    self.send(json!({"type": "light_set", "key": "output", "value": out}));
                }
            });
            let mut out_changed = None;
            prow(ui, "Address", "", |ui| {
                if let Some(v) = synced_field(ui, self.bufs.entry("lhost").or_default(), s(o, "host"), 140.0, "") {
                    out_changed = Some(("host", json!(v)));
                }
            });
            prow(ui, "Universe", "", |ui| {
                if let Some(v) = synced_field(ui, self.bufs.entry("luni").or_default(), &o["universe"].to_string(), 70.0, "") {
                    out_changed = Some(("universe", json!(v.trim().parse::<i64>().unwrap_or(0))));
                }
            });
            if let Some((k, v)) = out_changed {
                let mut out = o.clone();
                out[k] = v;
                self.send(json!({"type": "light_set", "key": "output", "value": out}));
            }
            if !s(g, "error").is_empty() {
                ui.label(RichText::new(s(g, "error")).size(11.5).color(ORANGE));
            }
            let rig = &g["rig"];
            let mut rig_changed = None;
            prow(ui, "Fixtures", "", |ui| {
                if let Some(v) = synced_field(ui, self.bufs.entry("lcount").or_default(), &rig["count"].to_string(), 70.0, "") {
                    rig_changed = Some(("count", json!(v.trim().parse::<i64>().unwrap_or(8))));
                }
            });
            prow(ui, "Start address", "", |ui| {
                if let Some(v) = synced_field(ui, self.bufs.entry("lstart").or_default(), &rig["start"].to_string(), 70.0, "") {
                    rig_changed = Some(("start", json!(v.trim().parse::<i64>().unwrap_or(1))));
                }
            });
            prow(ui, "Channels", "", |ui| {
                let types = [("rgb", "RGB (3)"), ("drgb", "Dimmer + RGB (4)"), ("rgbw", "RGBW (4)")];
                let cur = types.iter().find(|t| t.0 == s(rig, "type")).map_or("RGB (3)", |t| t.1);
                egui::ComboBox::from_id_salt("rigtype").width(140.0).selected_text(cur).show_ui(ui, |ui| {
                    for (v, n) in types {
                        if ui.selectable_label(s(rig, "type") == v, n).clicked() {
                            rig_changed = Some(("type", json!(v)));
                        }
                    }
                });
            });
            if let Some((k, v)) = rig_changed {
                let mut r = rig.clone();
                r[k] = v;
                self.send(json!({"type": "light_set", "key": "rig", "value": r}));
            }
            ui.label(sub("Test without lights: run QLC+ with an Art-Net input on this computer (address 127.0.0.1)."));
        });
    }

    // ---- Pad ------------------------------------------------------------------------------
    fn insp_pad(&mut self, ui: &mut egui::Ui) {
        let target = self.pad_target();
        let sub_text = if self.pad.on {
            match (&target, self.pad.follow) {
                (Some((_, shift, title)), true) => format!("Following “{title}”{}", if *shift != 0 { format!(" ({shift:+} st)") } else { String::new() }),
                _ => "Playing ambient drone".into(),
            }
        } else {
            target.as_ref().map_or("Off · Pick a key or press Play".into(), |t| format!("Song key: {}", t.0))
        };
        ui.add_space(12.0);
        egui::Frame::new().fill(RAISED).stroke(Stroke::new(1.0, SEP2)).corner_radius(10.0).inner_margin(14).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(RichText::new(&self.pad.key).strong().size(30.0).color(if self.pad.on { hex("#d68fff") } else { LABEL }));
                    ui.label(RichText::new(&sub_text).size(11.5).color(LABEL2));
                });
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    let (t, f, c) = if self.pad.on { ("⏸ Stop", PURPLE, Color32::WHITE) } else { ("▶ Play", LABEL, BG) };
                    if ui.add(egui::Button::new(RichText::new(t).color(c)).fill(f)).clicked() {
                        if self.pad.on { self.auto_pad = false; }
                        self.pad.toggle();
                    }
                    let (at, af, ac) = if self.auto_pad { ("✦ Auto Pad ON", GREEN, hex("#04220f")) } else { ("✦ Auto Pad", FILL, LABEL) };
                    if ui.add(egui::Button::new(RichText::new(at).strong().color(ac)).fill(af))
                        .on_hover_text("Figure out the key from the music and turn on the pad automatically").clicked()
                    {
                        self.toggle_auto_pad();
                    }
                });
            });
            if let Some(e) = &self.pad.error {
                ui.label(RichText::new(format!("No sound: {e}")).size(11.5).color(ORANGE));
            }
        });
        ui.add_space(12.0);
        ui.horizontal(|ui| {
            ui.label(caps("Keys"));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.label(sub(&target.as_ref().map_or("Tap to switch".into(), |t| format!("Song: {}", t.0))));
            });
        });
        let kw = (ui.available_width() - 18.0) / 4.0;
        for chunk in pad::KEYS.chunks(4) {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 6.0;
                for k in chunk {
                    let sel = self.pad.key == *k;
                    let b = egui::Button::new(RichText::new(*k).strong().color(if sel { Color32::WHITE } else { LABEL })).fill(if sel { PURPLE } else { RAISED }).min_size(Vec2::new(kw, 34.0));
                    let r = ui.add(b);
                    if target.as_ref().is_some_and(|t| t.0 == *k) {
                        ui.painter().circle_filled(r.rect.right_top() + Vec2::new(-7.0, 7.0), 2.5, GREEN);
                    }
                    if r.clicked() {
                        self.pad.set_key(k);
                    }
                }
            });
        }
        box_title(ui, "Pad sound", None);
        panel(ui, |ui| {
            prow(ui, "Follow song & AI key", "Crossfades when the song or key changes", |ui| {
                if let Some(v) = switch(ui, self.pad.follow) {
                    self.pad.follow = v;
                    self.pad.last_auto = None;
                }
            });
            let (mut vol, mut warmth) = (self.pad.vol, self.pad.warmth);
            if let Some(v) = pct_slider(ui, "Volume", vol) {
                vol = v;
            }
            if let Some(v) = pct_slider(ui, "Warmth", warmth) {
                warmth = v;
            }
            if (vol, warmth) != (self.pad.vol, self.pad.warmth) {
                self.pad.set_levels(vol, warmth);
            }
        });
    }

    // ---- AI -------------------------------------------------------------------------------
    fn insp_ai(&mut self, ui: &mut egui::Ui) {
        let (st, lv) = (self.st.clone(), self.lv.clone());
        let rec = s(&st["audio"], "mode") == "record";
        let listening = self.listening();
        let f = s(&lv, "mode") == "listen" && s(&lv, "status") == "following";
        let lsong = self.song(s(&lv, "lyric_song")).cloned();
        let (dot_c, text, title, why) = if rec {
            let n = lv["n_cues"].as_u64().unwrap_or(0);
            (RED, "Recording", self.song(s(&st["audio"], "song")).map_or(String::new(), |x| s(x, "title").into()), format!("{} recorded · {n} slide cues", mmss(lv["rec_t"].as_f64().unwrap_or(0.0))))
        } else if listening && f {
            let shift = lv["shift"].as_i64().unwrap_or(0);
            (GREEN, "Following the music", s(&lv, "title").into(), format!("Music match {:.0}% · {}", lv["match"].as_f64().unwrap_or(0.0) * 100.0, if shift != 0 { format!("key {shift:+}") } else { "same key".into() }))
        } else if let (true, Some(x)) = (listening, &lsong) {
            let conf = lv["confidence"].as_f64().map_or(String::new(), |c| format!(" · {:.0}% sure", c * 100.0));
            (GREEN, "Following the lyrics", s(x, "title").into(), format!("Slide {} by the words being sung{conf}", lv["lyric_slide"].as_u64().unwrap_or(0) + 1))
        } else if listening {
            let status = match s(&lv, "status") { "identifying" => "Identifying…", "following" => "Following", _ => "Waiting for music" };
            let exp = self.song(s(&lv, "expect")).map_or("Play or sing a song from the playlist".into(), |x| format!("Expecting “{}” next", s(x, "title")));
            (ACCENT, status, String::new(), exp)
        } else {
            (LABEL3, "Idle", String::new(), "Press Listen and play music.".into())
        };
        ui.add_space(12.0);
        egui::Frame::new().fill(RAISED).stroke(Stroke::new(1.0, SEP2)).corner_radius(12.0).inner_margin(14).show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                dot(ui, dot_c, 4.5);
                ui.label(RichText::new(text).strong().size(15.0));
            });
            ui.label(RichText::new(if title.is_empty() { " ".into() } else { title }).strong().size(18.0));
            ui.label(RichText::new(why).size(12.0).color(LABEL2));
            ui.add_space(8.0);
            let model = if st["ai"]["lyrics"] != true {
                "Off".to_string()
            } else {
                let base = match s(&lv, "lyrics") { "loading" => "Loading…", "ready" => "Ready", "error" => "Failed", "off" => "Off", _ => s(&st["ai"], "model") }.to_string();
                let ms = lv["asr_ms"].as_u64().unwrap_or(0);
                if s(&lv, "lyrics") == "ready" && ms > 0 { format!("{base} · {ms} ms") } else { base }
            };
            let pos = lv["pos"].as_f64().unwrap_or(0.0);
            let dur = lv["dur"].as_f64().unwrap_or(0.0);
            let m = lv["match"].as_f64().unwrap_or(0.0);
            let shift = lv["shift"].as_i64().unwrap_or(0);
            let lk = s(&lv, "live_key");
            let bpm = lv["tempo"].as_u64().unwrap_or(0);
            let key_label = if f {
                if !lk.is_empty() { format!("{lk} ({shift:+} st)") } else if shift == 0 { "Same as recording".into() } else { format!("{shift:+} semitones") }
            } else if listening && !lk.is_empty() {
                lk.to_string()
            } else {
                "–".into()
            };
            let tempo_label = if listening && bpm > 0 { format!("{bpm} BPM") } else { "–".into() };
            egui::Grid::new("kv").num_columns(2).spacing([14.0, 10.0]).show(ui, |ui| {
                kv(ui, "Key", key_label, None, false);
                kv(ui, "Tempo", tempo_label, None, false);
                ui.end_row();
                kv(ui, "Speech model", model, None, lv["asr_ms"].as_u64().unwrap_or(0) > 1000);
                kv(ui, "Match", if f { format!("{:.0}%", m * 100.0) } else { "–".into() }, Some((if f { m } else { 0.0 }, if m < 0.6 { ORANGE } else { ACCENT })), false);
                ui.end_row();
                if f {
                    kv(ui, "Position", format!("{} / {}", mmss(pos), mmss(dur)), Some((if dur > 0.0 { pos / dur } else { 0.0 }, ACCENT)), false);
                    ui.end_row();
                }
            });
            ui.add_space(8.0);
            egui::Frame::new().fill(BLACK).stroke(Stroke::new(1.0, SEP)).corner_radius(8.0).inner_margin(egui::Margin::symmetric(11, 9)).show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.label(caps("Heard"));
                let heard = s(&lv, "heard");
                let t = if !heard.is_empty() { heard } else if listening && st["ai"]["lyrics"] == true { "…" } else { "—" };
                ui.label(RichText::new(t).italics().size(12.5).color(LABEL2));
            });
            ui.add_space(10.0);
            let (t, fill, fg) = if listening { ("● Stop Listening", LABEL, BG) } else { ("Start Listening", FILL, LABEL) };
            if ui.add_enabled(!rec, egui::Button::new(RichText::new(t).strong().color(fg)).fill(fill).min_size(Vec2::new(ui.available_width(), 30.0))).clicked() {
                self.toggle_listen();
            }
        });
        box_title(ui, "Detectors", None);
        panel(ui, |ui| {
            prow(ui, "Music match", "Songs you taught it (recorded once)", |ui| {
                if let Some(v) = switch(ui, st["ai"]["music"] == true) {
                    self.send(json!({"type": "ai", "key": "music", "value": v}));
                }
            });
            prow(ui, "Lyrics", "Hears the words. No recording needed", |ui| {
                if let Some(v) = switch(ui, st["ai"]["lyrics"] == true) {
                    self.send(json!({"type": "ai", "key": "lyrics", "value": v}));
                }
            });
            prow(ui, "Speech model", "", |ui| self.model_combo(ui, "model1", false));
        });
        box_title(ui, "Teach", None);
        panel(ui, |ui| {
            let sg = self.view_song().cloned();
            let msg = match (&sg, rec) {
                (None, _) => "Select a song first.".to_string(),
                (_, true) => format!("Recording {}. Click each slide as it is sung, then stop.", self.song(s(&st["audio"], "song")).map_or("", |x| s(x, "title"))),
                (Some(x), _) if x["learned"] == true => {
                    format!("{} is learned ({}, {} cues).", s(x, "title"), mmss(x["duration"].as_f64().unwrap_or(0.0)), x["cues"].as_array().map_or(0, |c| c.len()))
                }
                (Some(x), _) => format!("Play {} once and click each slide as it is sung. Then it is recognised from its music too.", s(x, "title")),
            };
            ui.label(RichText::new(msg).color(LABEL2));
            ui.horizontal(|ui| {
                let b = egui::Button::new(RichText::new(if rec { "● Stop & Save" } else { "● Record" }).size(12.0).color(if rec { Color32::WHITE } else { LABEL })).fill(if rec { RED } else { FILL });
                if ui.add_enabled(sg.is_some() && !listening, b).clicked() {
                    dialogs::do_action(self, "teach");
                }
                if rec {
                    ui.label(sub(&format!("{} · {} cues", mmss(lv["rec_t"].as_f64().unwrap_or(0.0)), lv["n_cues"].as_u64().unwrap_or(0))));
                } else if sg.as_ref().is_some_and(|x| x["learned"] == true) && ui.add(egui::Button::new(RichText::new("Forget").color(RED)).frame_when_inactive(false)).clicked() {
                    dialogs::do_action(self, "forget");
                }
            });
        });
        box_title(ui, "Activity", None);
        panel(ui, |ui| {
            let log = st["log"].as_array().cloned().unwrap_or_default();
            if log.is_empty() {
                ui.label(sub("Nothing yet"));
            }
            for e in log.iter().take(80) {
                let c = match s(e, "kind") { "ai" => hex("#7ab8ff"), "rec" => hex("#ff8a83"), "warn" => ORANGE, "light" => hex("#ffd60a"), _ => LABEL2 };
                ui.horizontal_top(|ui| {
                    ui.label(RichText::new(s(e, "t")).monospace().size(10.5).color(LABEL3));
                    ui.add(egui::Label::new(RichText::new(s(e, "text")).size(11.5).color(c)).wrap());
                });
            }
        });
    }

    /// The speech-model picker, including models you trained (Settings and the AI tab share it).
    pub fn model_combo(&self, ui: &mut egui::Ui, id: &str, long: bool) {
        let mut opts: Vec<(String, String)> = if long {
            vec![("tiny.en".into(), "Fast (tiny, 75 MB)".into()), ("base.en".into(), "Balanced (base, 140 MB)".into()), ("small.en".into(), "Accurate (small, 460 MB)".into())]
        } else {
            vec![("tiny.en".into(), "Fast (tiny)".into()), ("base.en".into(), "Balanced (base)".into()), ("small.en".into(), "Accurate (small)".into())]
        };
        for m in self.st["ai"]["custom"].as_array().into_iter().flatten().filter_map(Value::as_str) {
            opts.push((m.into(), format!("Trained: {m}")));
        }
        let cur = s(&self.st["ai"], "model");
        let label = opts.iter().find(|o| o.0 == cur).map_or(cur.to_string(), |o| o.1.clone());
        egui::ComboBox::from_id_salt(id).width(160.0).selected_text(label).show_ui(ui, |ui| {
            for (v, n) in &opts {
                if ui.selectable_label(cur == v, n).clicked() {
                    self.send(json!({"type": "ai", "key": "model", "value": v}));
                }
            }
        });
    }
}

fn swatch_ring(ui: &egui::Ui, r: egui::Rect, sel: bool, hover: bool) {
    let (w, c) = if sel { (2.0, ACCENT) } else if hover { (1.0, LABEL3) } else { (0.5, SEP2) };
    ui.painter().rect_stroke(r, 6.0, Stroke::new(w, c), StrokeKind::Outside);
}

fn kv(ui: &mut egui::Ui, k: &str, v: String, bar: Option<(f64, Color32)>, warn: bool) {
    ui.vertical(|ui| {
        ui.spacing_mut().item_spacing.y = 3.0;
        ui.label(caps(k));
        ui.label(RichText::new(v).monospace().strong().color(if warn { ORANGE } else { LABEL }));
        if let Some((frac, c)) = bar {
            let (r, _) = ui.allocate_exact_size(Vec2::new(110.0, 4.0), Sense::hover());
            ui.painter().rect_filled(r, 2.0, FILL);
            ui.painter().rect_filled(egui::Rect::from_min_size(r.min, Vec2::new(r.width() * frac.clamp(0.0, 1.0) as f32, 4.0)), 2.0, c);
        }
    });
}
