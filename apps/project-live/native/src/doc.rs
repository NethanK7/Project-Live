//! Centre column: Preview / Program monitors and Take, the layers bar, and the open song's
//! slides (or the media library).

use crate::w::*;
use crate::{App, View, dialogs};
use eframe::egui::{self, Align, Align2, Color32, CornerRadius, FontId, Layout, Margin, RichText, Sense, Stroke, StrokeKind, Vec2};
use serde_json::{Value, json};

impl App {
    pub fn content(&mut self, ui: &mut egui::Ui) {
        egui::Frame::new().fill(BG).inner_margin(Margin { left: 18, right: 18, top: 14, bottom: 12 }).stroke(Stroke::new(1.0, SEP)).show(ui, |ui| {
            ui.set_width(ui.available_width());
            self.monitors(ui);
        });
        egui::Frame::new().fill(BG).inner_margin(Margin::symmetric(18, 8)).show(ui, |ui| {
            ui.set_width(ui.available_width());
            self.layers(ui);
        });
        egui::ScrollArea::vertical().auto_shrink(false).show(ui, |ui| {
            egui::Frame::new().inner_margin(Margin { left: 22, right: 22, top: 16, bottom: 40 }).show(ui, |ui| match self.view.clone() {
                View::Media => self.media_doc(ui),
                View::Song(_) => self.song_doc(ui),
            });
        });
    }

    pub fn timer_text(&self, out: &Value) -> Option<String> {
        out.get("timer").filter(|t| !t.is_null()).map(|t| mmss(self.timer_left(t)))
    }

    fn monitors(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        let media: Vec<Value> = self.media().to_vec();
        let mon_w = ((ui.available_width() - 132.0 - 28.0) / 2.0).clamp(160.0, 430.0);
        let total = mon_w * 2.0 + 132.0 + 28.0;
        ui.horizontal(|ui| {
            ui.add_space(((ui.available_width() - total) / 2.0).max(0.0));
            ui.spacing_mut().item_spacing.x = 14.0;
            // Preview
            ui.vertical(|ui| {
                ui.set_width(mon_w);
                ui.horizontal(|ui| {
                    pill(ui, "Preview", GREEN, hex("#04220f"));
                    let p = &st["preview"];
                    let po = &st["preview_output"];
                    let info = if p.is_null() {
                        "Nothing staged".to_string()
                    } else {
                        format!("{}{} · {} · {}", if p["by"] == "ai" { "AI suggests · " } else { "" }, s(po, "title"), s(po, "section"), p["slide"].as_u64().unwrap_or(0) + 1)
                    };
                    ui.add(egui::Label::new(RichText::new(info).size(11.5).color(LABEL2)).truncate());
                });
                let (r, _) = ui.allocate_exact_size(Vec2::new(mon_w, mon_w * 9.0 / 16.0), Sense::hover());
                monitor(ui, &st["preview_output"], &media, &mut self.thumbs, r, &self.logo_uri, None);
                ui.painter().rect_stroke(r, 8.0, Stroke::new(2.0, GREEN), StrokeKind::Outside);
            });
            // Transport
            ui.vertical(|ui| {
                ui.set_width(132.0);
                ui.add_space(26.0);
                let has_preview = !st["preview"].is_null();
                let take = egui::Button::new(RichText::new("TAKE").monospace().strong().size(15.0).color(if has_preview { Color32::WHITE } else { LABEL3 }))
                    .fill(if has_preview { RED } else { FILL })
                    .corner_radius(8.0)
                    .min_size(Vec2::new(132.0, 52.0));
                if ui.add_enabled(has_preview, take).on_hover_text("Send Preview to Program (Return)").clicked() {
                    self.send(json!({"type": "take"}));
                }
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    if ui.add(egui::Button::new("‹").min_size(Vec2::new(63.0, 30.0))).on_hover_text("Previous slide (←)").clicked() {
                        self.send(json!({"type": "step", "delta": -1}));
                    }
                    if ui.add(egui::Button::new("›").min_size(Vec2::new(63.0, 30.0))).on_hover_text("Next slide (→ or Space)").clicked() {
                        self.send(json!({"type": "step", "delta": 1}));
                    }
                });
                if let Some(v) = seg(ui, &[("live", "Program"), ("preview", "Preview")], if self.to_preview { "preview" } else { "live" }) {
                    self.to_preview = v == "preview";
                }
            });
            // Program
            ui.vertical(|ui| {
                ui.set_width(mon_w);
                ui.horizontal(|ui| {
                    pill(ui, "Program", RED, Color32::WHITE);
                    let o = &st["output"];
                    let info = if st["black"] == true {
                        "Faded to black".to_string()
                    } else if !s(o, "title").is_empty() {
                        format!("{} · {} · {}/{}{}", s(o, "title"), s(o, "section"), o["index"].as_u64().unwrap_or(0) + 1, o["count"], if st["slide_hidden"] == true { " (text cleared)" } else { "" })
                    } else if truthy(&o["media"]) {
                        "Media".into()
                    } else {
                        "Empty".into()
                    };
                    ui.add(egui::Label::new(RichText::new(info).size(11.5).color(LABEL2)).truncate());
                });
                let (r, _) = ui.allocate_exact_size(Vec2::new(mon_w, mon_w * 9.0 / 16.0), Sense::hover());
                let timer = self.timer_text(&st["output"]);
                monitor(ui, &st["output"], &media, &mut self.thumbs, r, &self.logo_uri, timer);
                ui.painter().rect_stroke(r, 8.0, Stroke::new(2.0, RED), StrokeKind::Outside);
            });
        });
    }

    fn layers(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        ui.horizontal(|ui| {
            ui.label(caps("Layers"));
            if ui.button("Clear All").on_hover_text("Clear everything (⇧Esc)").clicked() {
                self.send(json!({"type": "clear", "layer": "all"}));
            }
            ui.add(egui::Separator::default().vertical());
            let o = &st["output"];
            let layer_btn = |ui: &mut egui::Ui, label: &str, lit: bool, c: Color32, tip: &str| {
                let fg = if lit { LABEL } else { LABEL2 };
                let b = egui::Button::new(RichText::new(format!("●  {label}")).color(fg)).fill(Color32::TRANSPARENT);
                let r = ui.add(b).on_hover_text(tip);
                // repaint the dot in the layer's colour, glowing when the layer is on
                let dot_pos = r.rect.left_center() + Vec2::new(14.0, 0.0);
                ui.painter().circle_filled(dot_pos, 4.5, RAISED);
                ui.painter().circle_filled(dot_pos, 3.5, if lit { c } else { LABEL3 });
                if lit {
                    ui.painter().circle_filled(dot_pos, 6.0, c.gamma_multiply(0.25));
                }
                r.clicked()
            };
            let slide_on = !s(o, "text").is_empty() && st["slide_hidden"] != true;
            if layer_btn(ui, "Slide", slide_on, GREEN, "Clear the lyrics (Esc)") {
                self.send(json!({"type": "clear", "layer": "slide"}));
            }
            if layer_btn(ui, "Media", truthy(&st["media_layer"]), TEAL, "Stop the media (M)") {
                self.send(json!({"type": "clear", "layer": "media"}));
            }
            if layer_btn(ui, "Props", st["props"]["logo"] == true || truthy(&st["props"]["timer"]), PURPLE, "Clear the logo and timer") {
                self.send(json!({"type": "clear", "layer": "props"}));
            }
            if layer_btn(ui, "Message", st["message"]["on"] == true, ORANGE, "Hide the message") {
                self.send(json!({"type": "clear", "layer": "messages"}));
            }
            ui.add(egui::Separator::default().vertical());
            if layer_btn(ui, "Logo", st["props"]["logo"] == true, PURPLE, "Show the logo (L)") {
                self.toggle_logo();
            }
            let black = st["black"] == true;
            let b = egui::Button::new(RichText::new("Black").color(if black { Color32::WHITE } else { LABEL2 })).fill(if black { BLACK } else { Color32::TRANSPARENT });
            if ui.add(b).on_hover_text("Fade to black (B)").clicked() {
                self.send(json!({"type": "black"}));
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.spacing_mut().slider_width = 90.0;
                ui.add(egui::Slider::new(&mut self.card, 140.0..=320.0).show_value(false)).on_hover_text("Slide size");
                ui.label(RichText::new("▣").color(LABEL3));
            });
        });
    }

    fn song_doc(&mut self, ui: &mut egui::Ui) {
        let Some(sg) = self.view_song().cloned() else {
            ui.vertical_centered(|ui| {
                ui.add_space(70.0);
                ui.label(RichText::new("♪").size(38.0).color(LABEL3));
                ui.label(RichText::new(if self.connected { "No song selected" } else { "Connecting to the engine…" }).strong().size(16.0));
                ui.label(RichText::new("Pick a song in the sidebar, write a new one, or import lyric files.").color(LABEL2));
                ui.horizontal(|ui| {
                    ui.add_space(ui.available_width() / 2.0 - 90.0);
                    if ui.add(egui::Button::new(RichText::new("+ New Song").color(BG)).fill(LABEL)).clicked() {
                        self.editor = Some(dialogs::Editor::new(None));
                    }
                    if ui.button("Import").clicked() {
                        dialogs::do_action(self, "import");
                    }
                });
            });
            return;
        };
        let st = self.st.clone();
        let id = s(&sg, "id").to_string();
        let rec = s(&st["audio"], "mode") == "record" && s(&st["audio"], "song") == id;
        let in_pl = self.active_pl().and_then(|p| p["items"].as_array()).is_some_and(|items| items.iter().any(|i| i["type"] == "song" && s(i, "id") == id));
        ui.horizontal(|ui| {
            ui.label(RichText::new(s(&sg, "title")).strong().size(22.0));
            for (label, v) in [("Key", s(&sg, "key")), ("", s(&sg, "bpm")), ("CCLI", s(&sg, "ccli"))] {
                if !v.is_empty() {
                    let t = if label.is_empty() { format!("{v} BPM") } else { format!("{label} {v}") };
                    pill(ui, &t, Color32::TRANSPARENT, LABEL2);
                }
            }
            if sg["learned"] == true {
                let n = sg["cues"].as_array().map_or(0, |c| c.len());
                pill(ui, &format!("✦ Learned · {} · {n} cues", mmss(sg["duration"].as_f64().unwrap_or(0.0))), GREEN.gamma_multiply(0.16), GREEN)
                    .on_hover_text("The app can recognise this song from its music");
            } else {
                pill(ui, "Lyrics only", Color32::TRANSPARENT, LABEL2).on_hover_text("Found by its lyrics. Record it once to also recognise the music.");
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.add(egui::Button::new("🗑").frame_when_inactive(false)).on_hover_text("Delete song").clicked() {
                    dialogs::do_action(self, "delete");
                }
                if ui.small_button("Edit").clicked() {
                    dialogs::do_action(self, "edit");
                }
                let teach = egui::Button::new(RichText::new(if rec { "● Stop & Save" } else { "● Teach" }).size(12.0).color(if rec { Color32::WHITE } else { LABEL })).fill(if rec { RED } else { FILL });
                if ui.add(teach).on_hover_text("Record the band playing this song so the app learns its music").clicked() {
                    dialogs::do_action(self, "teach");
                }
                if !in_pl && ui.small_button("+ Playlist").clicked() {
                    dialogs::do_action(self, "addpl");
                }
            });
        });
        ui.horizontal(|ui| {
            ui.label(RichText::new(s(&sg, "artist")).color(LABEL2));
            if rec {
                ui.label(RichText::new("Recording: click each slide as it is sung").strong().color(RED));
            }
        });
        let mut cues: std::collections::HashMap<u64, Vec<String>> = Default::default();
        for c in sg["cues"].as_array().into_iter().flatten() {
            cues.entry(c["slide"].as_u64().unwrap_or(0)).or_default().push(mmss(c["t"].as_f64().unwrap_or(0.0)));
        }
        let live_i = if s(&st["live"], "song") == id { st["live"]["slide"].as_u64() } else { None };
        let pre = if s(&st["preview"], "song") == id { st["preview"]["slide"].as_u64() } else { None };
        let pre_ai = st["preview"]["by"] == "ai";
        let bg = s(&st["theme"], "bg");
        let bg = if bg.starts_with("media:") { "none" } else { bg };
        let sections = sg["sections"].as_array().cloned().unwrap_or_default();
        if sections.is_empty() {
            ui.vertical_centered(|ui| {
                ui.add_space(60.0);
                ui.label(RichText::new("No slides yet").strong().size(16.0));
                ui.label(RichText::new("Press Edit to add lyrics.").color(LABEL2));
            });
        }
        for sec in &sections {
            let name = s(sec, "name");
            let col = group_color(name);
            ui.add_space(14.0);
            ui.horizontal(|ui| {
                let (r, _) = ui.allocate_exact_size(Vec2::splat(10.0), Sense::hover());
                ui.painter().rect_filled(r, 3.0, col);
                ui.label(caps(name).color(LABEL2));
            });
            ui.add_space(4.0);
            ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing = Vec2::splat(12.0);
                let per_row = ((ui.available_width() + 12.0) / (self.card + 12.0)).floor().max(1.0);
                let w = (ui.available_width() + 12.0) / per_row - 12.0; // like CSS auto-fill minmax(card, 1fr)
                for sl in sec["slides"].as_array().into_iter().flatten() {
                    let i = sl["i"].as_u64().unwrap_or(0);
                    let live = live_i == Some(i);
                    let is_pre = !live && pre == Some(i);
                    let cue = cues.get(&i).map(|c| c.join(" "));
                    let hidden = live && st["slide_hidden"] == true;
                    let resp = card(ui, w, s(sl, "text"), i, name, col, bg, live, is_pre, is_pre && pre_ai, hidden, cue.as_deref());
                    if resp.double_clicked() {
                        self.click_slide(&id, i, true);
                    } else if resp.clicked() {
                        self.click_slide(&id, i, false);
                    }
                }
            });
        }
    }

    fn media_doc(&mut self, ui: &mut egui::Ui) {
        let st = self.st.clone();
        ui.horizontal(|ui| {
            ui.label(RichText::new("Media").strong().size(22.0));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.add(egui::Button::new(RichText::new("+ Add Media").color(BG)).fill(LABEL)).clicked() {
                    dialogs::do_action(self, "addmedia");
                }
            });
        });
        ui.label(RichText::new("Click to play on Program. Set any item as the background behind the lyrics.").color(LABEL2));
        ui.add_space(14.0);
        let media: Vec<Value> = self.media().to_vec();
        if media.is_empty() {
            ui.vertical_centered(|ui| {
                ui.add_space(60.0);
                ui.label(RichText::new("No media yet").strong().size(16.0));
                ui.label(RichText::new("Images and videos are played from where they are on disk.").color(LABEL2));
            });
            return;
        }
        let on = s(&st["media_layer"], "id").to_string();
        let bg = s(&st["theme"], "bg").to_string();
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing = Vec2::splat(14.0);
            let per_row = ((ui.available_width() + 14.0) / 214.0).floor().max(1.0);
            let w = (ui.available_width() + 14.0) / per_row - 14.0;
            for m in &media {
                let id = s(m, "id").to_string();
                egui::Frame::new().fill(RAISED).stroke(Stroke::new(if id == on { 2.5 } else { 1.0 }, if id == on { RED } else { SEP2 })).corner_radius(9.0).show(ui, |ui| {
                    ui.set_width(w);
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 0.0;
                        let (r, resp) = ui.allocate_exact_size(Vec2::new(w, w * 9.0 / 16.0), Sense::click());
                        media_image(ui, &mut self.thumbs, m, r, 9);
                        if resp.on_hover_cursor(egui::CursorIcon::PointingHand).clicked() {
                            self.send(json!({"type": "media_play", "id": id}));
                        }
                        egui::Frame::new().inner_margin(Margin::symmetric(8, 6)).show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.add(egui::Label::new(RichText::new(s(m, "name")).size(12.0)).truncate());
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                    if ui.add(egui::Button::new("🗑").small().frame_when_inactive(false)).on_hover_text("Remove from Project Live (the file is not deleted)").clicked() {
                                        self.send(json!({"type": "media_remove", "id": id}));
                                    }
                                    let is_bg = bg == format!("media:{id}");
                                    if ui.small_button(if is_bg { "✓ Background" } else { "Background" }).on_hover_text("Use behind the lyrics").clicked() {
                                        let v = if is_bg { "aurora".to_string() } else { format!("media:{id}") };
                                        self.send(json!({"type": "theme", "key": "bg", "value": v}));
                                    }
                                });
                            });
                        });
                    });
                });
            }
        });
    }
}

/// One slide card: the slide on the show's background, its number and section, and the live / next rings.
#[allow(clippy::too_many_arguments)]
fn card(ui: &mut egui::Ui, w: f32, text: &str, i: u64, section: &str, col: Color32, bg: &str, live: bool, pre: bool, ai: bool, hidden: bool, cue: Option<&str>) -> egui::Response {
    let face_h = w * 9.0 / 16.0;
    let (r, resp) = ui.allocate_exact_size(Vec2::new(w, face_h + 22.0), Sense::click());
    let p = ui.painter_at(r.expand(4.0));
    let face = egui::Rect::from_min_size(r.min, Vec2::new(w, face_h));
    p.rect_filled(r, 9.0, RAISED);
    let fp = ui.painter_at(face);
    paint_preset(&fp, face, if bg.is_empty() { "aurora" } else { bg });
    fp.rect_filled(face, 0.0, Color32::from_black_alpha(70)); // cards are dimmer than the real output, like the web UI
    let fs = 11.0 * (w / 186.0).clamp(0.85, 1.5);
    let mut job = egui::text::LayoutJob::simple(text.to_string(), FontId::proportional(fs), Color32::WHITE, w - 20.0);
    job.halign = Align::Center;
    let galley = fp.layout_job(job);
    let pos = egui::pos2(face.center().x, face.center().y - galley.size().y / 2.0);
    let alpha = if hidden { 0.45 } else { 1.0 };
    fp.galley(pos, galley, Color32::WHITE.gamma_multiply(alpha));
    let foot = egui::Rect::from_min_size(face.left_bottom(), Vec2::new(w, 22.0));
    p.rect_filled(foot, CornerRadius { nw: 0, ne: 0, sw: 9, se: 9 }, RAISED);
    p.line_segment([foot.left_top(), foot.right_top()], Stroke::new(2.0, col));
    p.text(foot.left_center() + Vec2::new(8.0, 1.0), Align2::LEFT_CENTER, format!("{}  {section}", i + 1), FontId::monospace(10.0), LABEL2);
    if let Some(c) = cue {
        p.text(foot.right_center() - Vec2::new(8.0, -1.0), Align2::RIGHT_CENTER, c, FontId::monospace(10.0), GREEN);
    }
    let (ring, width) = if live { (RED, 2.5) } else if pre { (GREEN, 2.5) } else if resp.hovered() { (Color32::from_gray(90), 1.0) } else { (SEP2, 1.0) };
    p.rect_stroke(r, 9.0, Stroke::new(width, ring), StrokeKind::Outside);
    let badge = |text: &str, at: egui::Pos2, fill: Color32, fg: Color32| {
        let g = p.layout_no_wrap(text.to_string(), FontId::proportional(9.5), fg);
        let br = egui::Rect::from_min_size(at, g.size() + Vec2::new(12.0, 4.0));
        p.rect_filled(br, 6.0, fill);
        p.galley(br.center() - g.size() / 2.0, g, fg);
    };
    if live {
        badge("LIVE", face.left_top() + Vec2::splat(6.0), RED, Color32::WHITE);
    } else if pre {
        badge("NEXT", face.left_top() + Vec2::splat(6.0), GREEN, hex("#04220f"));
    }
    if ai {
        badge("AI", face.right_top() + Vec2::new(-30.0, 6.0), ACCENT, Color32::WHITE);
    }
    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
}
