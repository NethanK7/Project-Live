//! Look and small widgets, matching ui/operator.css: near-black canvas, hairline borders,
//! monospace labels, Apple controls (segmented control, switch).

use eframe::egui::{self, Align, Align2, Color32, CornerRadius, FontFamily, FontId, Layout, RichText, Sense, Stroke, StrokeKind, Vec2};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;

pub const BG: Color32 = Color32::from_rgb(0x0a, 0x0a, 0x0a);
pub const BLACK: Color32 = Color32::from_rgb(0, 0, 0);
pub const RAISED: Color32 = Color32::from_rgb(0x11, 0x11, 0x11);
pub const FILL: Color32 = Color32::from_rgb(0x1a, 0x1a, 0x1a);
pub const FILL2: Color32 = Color32::from_rgb(0x24, 0x24, 0x24);
pub const SEP: Color32 = Color32::from_rgb(0x1f, 0x1f, 0x1f);
pub const SEP2: Color32 = Color32::from_rgb(0x2e, 0x2e, 0x2e);
pub const LABEL: Color32 = Color32::from_rgb(0xed, 0xed, 0xed);
pub const LABEL2: Color32 = Color32::from_rgb(0xa1, 0xa1, 0xa1);
pub const LABEL3: Color32 = Color32::from_rgb(0x6b, 0x6b, 0x6b);
pub const RED: Color32 = Color32::from_rgb(0xff, 0x45, 0x3a);
pub const GREEN: Color32 = Color32::from_rgb(0x30, 0xd1, 0x58);
pub const ORANGE: Color32 = Color32::from_rgb(0xff, 0x9f, 0x0a);
pub const ACCENT: Color32 = Color32::from_rgb(0x0a, 0x84, 0xff);
pub const PURPLE: Color32 = Color32::from_rgb(0xbf, 0x5a, 0xf2);
pub const TEAL: Color32 = Color32::from_rgb(0x64, 0xd2, 0xff);

pub fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub fn truthy(v: &Value) -> bool {
    !(v.is_null() || *v == false || *v == "" || *v == 0)
}

pub fn hex(h: &str) -> Color32 {
    let n = u32::from_str_radix(h.trim_start_matches('#'), 16).unwrap_or(0x8e8e93);
    Color32::from_rgb((n >> 16) as u8, (n >> 8) as u8, n as u8)
}

pub fn group_color(name: &str) -> Color32 {
    let n = name.to_lowercase();
    const T: [(&str, &str); 8] = [
        ("pre-chorus", "#ff9f0a"), ("chorus", "#ff375f"), ("bridge", "#bf5af2"), ("verse", "#0a84ff"),
        ("intro", "#64d2ff"), ("outro", "#64d2ff"), ("ending", "#64d2ff"), ("tag", "#ffd60a"),
    ];
    hex(T.iter().find(|(k, _)| n.contains(k)).map_or("#8e8e93", |(_, c)| c))
}

/// 3:05, 1:02:03, −0:12 (the web UI's mmss)
pub fn mmss(t: f64) -> String {
    let neg = t < 0.0;
    let t = t.abs().round() as i64;
    let (h, m, s) = (t / 3600, t % 3600 / 60, t % 60);
    let body = if h > 0 { format!("{h}:{m:02}:{s:02}") } else { format!("{m}:{s:02}") };
    if neg { format!("−{body}") } else { body }
}

/// "5:00", "90", "1:02:03" -> seconds
pub fn parse_duration(v: &str) -> Option<i64> {
    let parts: Vec<i64> = v.trim().split(':').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    Some(parts.iter().fold(0, |acc, p| acc * 60 + p))
}

/// "Walk-in 5:00" -> ("Walk-in", Some(300))
pub fn name_and_time(v: &str) -> (String, Option<i64>) {
    let v = v.trim();
    match v.rsplit_once(' ') {
        Some((name, t)) if t.chars().all(|c| c.is_ascii_digit() || c == ':') => (name.trim().to_string(), parse_duration(t)),
        _ if v.chars().all(|c| c.is_ascii_digit() || c == ':') => (String::new(), parse_duration(v)),
        _ => (v.to_string(), None),
    }
}

pub fn caps(t: &str) -> RichText {
    RichText::new(t.to_uppercase()).monospace().size(10.5).color(LABEL3)
}

pub fn sub(t: &str) -> RichText {
    RichText::new(t).size(11.5).color(LABEL3)
}

pub fn pill(ui: &mut egui::Ui, text: &str, fill: Color32, fg: Color32) -> egui::Response {
    let galley = ui.painter().layout_no_wrap(text.to_uppercase(), FontId::monospace(10.0), fg);
    let (r, resp) = ui.allocate_exact_size(galley.size() + Vec2::new(12.0, 6.0), Sense::click());
    ui.painter().rect_filled(r, 5.0, fill);
    if fill == Color32::TRANSPARENT {
        ui.painter().rect_stroke(r, 5.0, Stroke::new(1.0, SEP2), StrokeKind::Inside);
    }
    ui.painter().galley(r.center() - galley.size() / 2.0, galley, fg);
    resp
}

pub fn dot(ui: &mut egui::Ui, c: Color32, r: f32) {
    let (rect, _) = ui.allocate_exact_size(Vec2::splat(r * 2.0 + 2.0), Sense::hover());
    ui.painter().circle_filled(rect.center(), r, c);
}

/// macOS segmented control. Returns the value clicked.
pub fn seg(ui: &mut egui::Ui, opts: &[(&str, &str)], cur: &str) -> Option<String> {
    let mut out = None;
    egui::Frame::new().fill(RAISED).stroke(Stroke::new(1.0, SEP)).corner_radius(7.0).inner_margin(2.0).show(ui, |ui| {
        ui.spacing_mut().item_spacing.x = 2.0;
        ui.spacing_mut().button_padding = Vec2::new(9.0, 3.0);
        ui.horizontal(|ui| {
            // inside a right-to-left row egui lays out backwards: feed it the options reversed
            let rtl = ui.layout().prefer_right_to_left();
            let ordered: Vec<_> = if rtl { opts.iter().rev().collect() } else { opts.iter().collect() };
            for (v, label) in ordered {
                let sel = *v == cur;
                let b = egui::Button::new(RichText::new(*label).size(12.0).color(if sel { LABEL } else { LABEL2 }))
                    .fill(if sel { FILL2 } else { Color32::TRANSPARENT })
                    .stroke(if sel { Stroke::new(1.0, SEP2) } else { Stroke::NONE });
                if ui.add(b).clicked() {
                    out = Some(v.to_string());
                }
            }
        });
    });
    out
}

/// iOS/macOS switch. Returns the new value when flipped.
pub fn switch(ui: &mut egui::Ui, on: bool) -> Option<bool> {
    let (r, resp) = ui.allocate_exact_size(Vec2::new(32.0, 19.0), Sense::click());
    let t = ui.ctx().animate_bool_responsive(resp.id, on);
    let p = ui.painter();
    p.rect_filled(r, 9.5, FILL2.lerp_to_gamma(GREEN, t));
    let x = egui::lerp(r.left() + 9.5..=r.right() - 9.5, t);
    p.circle_filled(egui::pos2(x, r.center().y), 7.5, Color32::WHITE);
    resp.clicked().then_some(!on)
}

/// A grouped panel (rounded, hairline) like .panel
pub fn panel<R>(ui: &mut egui::Ui, add: impl FnOnce(&mut egui::Ui) -> R) -> R {
    egui::Frame::new().fill(RAISED).stroke(Stroke::new(1.0, SEP)).corner_radius(10.0).inner_margin(egui::Margin::symmetric(11, 6)).show(ui, |ui| {
        ui.set_width(ui.available_width());
        add(ui)
    })
    .inner
}

/// Label on the left, controls on the right (.prow)
pub fn prow(ui: &mut egui::Ui, label: &str, hint: &str, right: impl FnOnce(&mut egui::Ui)) {
    ui.horizontal(|ui| {
        ui.set_min_height(30.0);
        ui.vertical(|ui| {
            ui.add_space(if hint.is_empty() { 6.0 } else { 2.0 });
            ui.label(RichText::new(label).color(LABEL));
            if !hint.is_empty() {
                ui.label(sub(hint));
            }
        });
        ui.with_layout(Layout::right_to_left(Align::Center), right);
    });
}

/// Box title with an optional button on the right (.box-title). Returns true when the button is clicked.
pub fn box_title(ui: &mut egui::Ui, title: &str, button: Option<&str>) -> bool {
    ui.add_space(12.0);
    let mut clicked = false;
    ui.horizontal(|ui| {
        ui.label(caps(title));
        if let Some(b) = button {
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                clicked = ui.small_button(b).clicked();
            });
        }
    });
    clicked
}

/// Slider 0..1 shown as a percentage. Returns the new value while dragging.
pub fn pct_slider(ui: &mut egui::Ui, label: &str, v: f32) -> Option<f32> {
    let mut x = (v * 100.0).round();
    let mut out = None;
    ui.horizontal(|ui| {
        ui.add_sized([62.0, 20.0], egui::Label::new(label));
        ui.spacing_mut().slider_width = (ui.available_width() - 48.0).max(60.0);
        if ui.add(egui::Slider::new(&mut x, 0.0..=100.0).show_value(false)).changed() {
            out = Some(x / 100.0);
        }
        ui.label(RichText::new(format!("{x:.0}%")).monospace().color(LABEL2));
    });
    out
}

/// A text field that shows the engine's value until you edit it; returns the text when you commit (Enter or leave the field).
pub fn synced_field(ui: &mut egui::Ui, buf: &mut String, server: &str, width: f32, hint: &str) -> Option<String> {
    let id = ui.next_auto_id();
    if !ui.memory(|m| m.has_focus(id)) && buf != server {
        *buf = server.to_string();
    }
    let r = ui.add(egui::TextEdit::singleline(buf).id(id).desired_width(width).hint_text(hint));
    (r.lost_focus() && buf != server).then(|| buf.clone())
}

pub fn style(ctx: &egui::Context) {
    // San Francisco and the other Apple faces the audience screen can use.
    let mut fonts = egui::FontDefinitions::default();
    let faces: [(&str, &str, FontFamily); 5] = [
        ("sf", "/System/Library/Fonts/SFNS.ttf", FontFamily::Proportional),
        ("sfmono", "/System/Library/Fonts/SFNSMono.ttf", FontFamily::Monospace),
        ("newyork", "/System/Library/Fonts/NewYork.ttf", FontFamily::Name("serif".into())),
        ("rounded", "/System/Library/Fonts/SFNSRounded.ttf", FontFamily::Name("rounded".into())),
        ("condensed", "/System/Library/Fonts/Avenir Next Condensed.ttc", FontFamily::Name("condensed".into())),
    ];
    for (name, path, family) in faces {
        let fallback = fonts.families[&FontFamily::Proportional].clone();
        let fam = fonts.families.entry(family).or_insert(fallback);
        if let Ok(bytes) = std::fs::read(path) {
            fonts.font_data.insert(name.into(), egui::FontData::from_owned(bytes).into());
            fam.insert(0, name.into());
        }
    }
    ctx.set_fonts(fonts);
    ctx.all_styles_mut(|st| {
        let v = &mut st.visuals;
        *v = egui::Visuals::dark();
        v.panel_fill = BG;
        v.window_fill = RAISED;
        v.extreme_bg_color = BLACK;
        v.faint_bg_color = RAISED;
        v.selection.bg_fill = ACCENT.gamma_multiply(0.6);
        v.window_stroke = Stroke::new(1.0, SEP2);
        v.window_corner_radius = CornerRadius::same(12);
        for (w, fill) in [(&mut v.widgets.inactive, FILL), (&mut v.widgets.hovered, FILL2), (&mut v.widgets.active, FILL2), (&mut v.widgets.open, FILL2)] {
            w.bg_fill = fill;
            w.weak_bg_fill = fill;
            w.bg_stroke = Stroke::new(1.0, SEP2);
            w.corner_radius = CornerRadius::same(6);
            w.fg_stroke = Stroke::new(1.0, LABEL);
        }
        v.widgets.noninteractive.bg_stroke = Stroke::new(1.0, SEP);
        v.widgets.noninteractive.fg_stroke = Stroke::new(1.0, LABEL2);
        st.spacing.item_spacing = Vec2::new(8.0, 6.0);
        st.spacing.button_padding = Vec2::new(10.0, 5.0);
        st.text_styles.insert(egui::TextStyle::Body, FontId::proportional(13.0));
        st.text_styles.insert(egui::TextStyle::Button, FontId::proportional(13.0));
        st.text_styles.insert(egui::TextStyle::Small, FontId::proportional(11.5));
    });
}

// ---- displays --------------------------------------------------------------------------

#[derive(Clone, PartialEq)]
pub struct Display {
    pub name: String,
    pub pos: [f32; 2],  // top-left, in points, in the desktop's coordinates
    pub size: [f32; 2],
}

/// Connected displays; the first is the main one (with the menu bar).
pub fn displays() -> Vec<Display> {
    // shortcut: macOS only (AppKit through osascript); Windows would need EnumDisplayMonitors.
    const JS: &str = r#"ObjC.import("AppKit"); const s = $.NSScreen.screens; const o = [];
        for (let i = 0; i < s.count; i++) { const c = s.objectAtIndex(i), f = c.frame;
          o.push({name: c.localizedName.js, x: f.origin.x, y: f.origin.y, w: f.size.width, h: f.size.height}); }
        JSON.stringify(o)"#;
    let out = std::process::Command::new("osascript").args(["-l", "JavaScript", "-e", JS]).output();
    let list: Vec<Value> = out.ok().and_then(|o| serde_json::from_slice(&o.stdout).ok()).unwrap_or_default();
    let f = |d: &Value, k: &str| d[k].as_f64().unwrap_or(0.0) as f32;
    let main_h = list.first().map_or(0.0, |d| f(d, "h"));
    // AppKit counts y up from the bottom of the main display; windows are placed from the top.
    list.iter().map(|d| Display { name: s(d, "name").to_string(), pos: [f(d, "x"), main_h - f(d, "y") - f(d, "h")], size: [f(d, "w"), f(d, "h")] }).collect()
}

// ---- media thumbnails ------------------------------------------------------------------

/// Image URIs for media items. Pictures load from their file; videos get a Quick Look
/// thumbnail made once in the background.
#[derive(Default)]
pub struct Thumbs {
    video: HashMap<String, Option<PathBuf>>,
    pub videos: crate::video::Videos,
}

impl Thumbs {
    pub fn uri(&mut self, m: &Value, ctx: &egui::Context) -> Option<String> {
        let (id, path) = (s(m, "id").to_string(), s(m, "path").to_string());
        if s(m, "kind") != "video" {
            return Some(format!("file://{path}"));
        }
        let dir = std::env::temp_dir().join("project-live-thumbs");
        let png = dir.join(format!("{}.png", std::path::Path::new(&path).file_name()?.to_string_lossy()));
        match self.video.get(&id) {
            Some(Some(p)) => return Some(format!("file://{}", p.display())),
            Some(None) => {
                if png.exists() {
                    self.video.insert(id, Some(png.clone()));
                    return Some(format!("file://{}", png.display()));
                }
            }
            None => {
                self.video.insert(id, None);
                let ctx = ctx.clone();
                // shortcut: macOS Quick Look makes the thumbnail; Windows would need ffmpeg or the OS thumbnail cache.
                std::thread::spawn(move || {
                    let _ = std::fs::create_dir_all(&dir);
                    let _ = std::process::Command::new("qlmanage").args(["-t", "-s", "480", "-o"]).arg(&dir).arg(&path).output();
                    ctx.request_repaint();
                });
            }
        }
        None
    }
}

pub fn media_image(ui: &mut egui::Ui, thumbs: &mut Thumbs, m: &Value, rect: egui::Rect, radius: u8) {
    ui.painter().rect_filled(rect, radius, BLACK);
    if let Some(uri) = thumbs.uri(m, ui.ctx()) {
        egui::Image::new(uri).corner_radius(radius).maintain_aspect_ratio(false).paint_at(ui, rect);
    }
    let icon = if s(m, "kind") == "video" { "▶" } else { "▣" };
    ui.painter().text(rect.left_bottom() + Vec2::new(5.0, -4.0), Align2::LEFT_BOTTOM, icon, FontId::proportional(10.0), Color32::WHITE);
}

// ---- output monitor ---------------------------------------------------------------------

fn preset(name: &str) -> (Color32, Color32, Color32) {
    match name {
        "sunset" => (hex("#b3471d"), hex("#7a1f4b"), hex("#1a0b12")),
        "deep" => (hex("#0f4c5c"), hex("#14313f"), hex("#050d12")),
        "forest" => (hex("#1e5b3a"), hex("#3d4f12"), hex("#07110b")),
        "none" => (BLACK, BLACK, BLACK),
        _ => (hex("#27408b"), hex("#6a2c70"), hex("#0a0d1c")),
    }
}

/// Paint a preset background (two soft glows on a dark base, like the CSS radial gradients).
pub fn paint_preset(p: &egui::Painter, r: egui::Rect, name: &str) {
    let (a, b, base) = preset(name);
    p.rect_filled(r, 0.0, base);
    if name == "none" {
        return;
    }
    let spots = match name {
        "sunset" => [(0.30, 0.75, a), (0.75, 0.25, b)],
        "deep" => [(0.50, 0.40, a), (0.80, 0.80, b)],
        "forest" => [(0.30, 0.30, a), (0.75, 0.75, b)],
        _ => [(0.25, 0.30, a), (0.75, 0.70, b)],
    };
    for (x, y, c) in spots {
        let centre = r.lerp_inside(Vec2::new(x, y));
        let max = r.width() * 0.6;
        for i in 0..16 {
            let k = i as f32 / 16.0;
            p.circle_filled(centre, max * (1.0 - k), c.gamma_multiply(0.07 + 0.02 * k));
        }
    }
}

/// One output (Program or Preview) the way the audience screen draws it (ui/audience.html).
/// Media on an output: a video plays (shared player), a picture is drawn as it is.
fn media_live(ui: &mut egui::Ui, thumbs: &mut Thumbs, m: &Value, rect: egui::Rect, looping: bool) {
    if s(m, "kind") == "video" {
        if let Some(tex) = thumbs.videos.texture(ui.ctx(), s(m, "path"), looping) {
            ui.painter().rect_filled(rect, 0.0, BLACK);
            return crate::video::paint(ui, tex, rect);
        }
    }
    media_image(ui, thumbs, m, rect, 0); // a picture, or a video's thumbnail until its first frame arrives
}

pub fn monitor(ui: &mut egui::Ui, out: &Value, media: &[Value], thumbs: &mut Thumbs, rect: egui::Rect, logo: &str, timer_text: Option<String>) {
    let p = ui.painter_at(rect);
    let theme = &out["theme"];
    let w = rect.width();
    if out["bg"]["type"] == "media" {
        if let Some(m) = media.iter().find(|m| s(m, "id") == s(&out["bg"], "id")) {
            media_live(ui, thumbs, m, rect, true); // backgrounds always loop
        }
    } else {
        paint_preset(&p, rect, s(&out["bg"], "name"));
    }
    if let Some(m) = out["media"].get("id").and_then(|id| media.iter().find(|m| m["id"] == *id)) {
        media_live(ui, thumbs, m, rect, out["media"]["loop"] == true);
    }
    let text = if truthy(&out["hidden"]) { "" } else { s(out, "text") };
    let lower = s(theme, "align") == "lower";
    if truthy(&out["logo"]) {
        let logo_r = egui::Rect::from_center_size(rect.center(), Vec2::new(w * 0.62, rect.height() * 0.38));
        egui::Image::new(logo).paint_at(ui, logo_r);
    } else if !text.is_empty() {
        let vw = w / 100.0;
        let size = match (lower, s(theme, "size")) {
            (false, "s") => 4.2, (false, "l") => 6.2, (false, "xl") => 7.4, (false, _) => 5.2,
            (true, "s") => 3.0, (true, "l") => 4.2, (true, "xl") => 5.0, (true, _) => 3.6,
        } * vw;
        let family = match s(theme, "font") {
            "serif" => FontFamily::Name("serif".into()),
            "rounded" => FontFamily::Name("rounded".into()),
            "condensed" => FontFamily::Name("condensed".into()),
            "mono" => FontFamily::Monospace,
            _ => FontFamily::Proportional,
        };
        let text = if truthy(&theme["caps"]) { text.to_uppercase() } else { text.to_string() };
        let color = hex(s(theme, "color")).gamma_multiply(1.0);
        let wrap = w - 14.0 * vw;
        let mut job = egui::text::LayoutJob::simple(text.clone(), FontId::new(size, family.clone()), color, wrap);
        job.halign = Align::Center;
        let galley = p.layout_job(job);
        let gs = galley.size();
        let cx = rect.center().x;
        let y = match s(theme, "align") {
            "top" => rect.top() + 5.0 * vw,
            "lower" => rect.bottom() - 5.0 * vw - gs.y,
            _ => rect.center().y - gs.y / 2.0,
        };
        if lower {
            let bx = egui::Rect::from_center_size(egui::pos2(cx, y + gs.y / 2.0), gs + Vec2::new(5.2 * vw, 2.4 * vw));
            p.rect_filled(bx, 1.2 * vw, Color32::from_black_alpha(140));
        }
        if truthy(&theme["shadow"]) {
            let mut sj = egui::text::LayoutJob::simple(text, FontId::new(size, family), Color32::from_black_alpha(170), wrap);
            sj.halign = Align::Center;
            p.galley(egui::pos2(cx, y + 0.25 * vw), p.layout_job(sj), BLACK);
        }
        p.galley(egui::pos2(cx, y), galley, color);
    }
    if let Some(t) = timer_text {
        let big = text.is_empty() && !truthy(&out["logo"]);
        if big {
            p.text(rect.center(), Align2::CENTER_CENTER, t, FontId::proportional(w * 0.14), Color32::WHITE);
        } else {
            let g = p.layout_no_wrap(t, FontId::proportional(w * 0.04), Color32::WHITE);
            let r = egui::Rect::from_min_size(rect.right_bottom() - g.size() - Vec2::splat(w * 0.03) - Vec2::new(w * 0.036, w * 0.012), g.size() + Vec2::new(w * 0.036, w * 0.012));
            p.rect_filled(r, w * 0.014, Color32::from_black_alpha(140));
            p.galley(r.center() - g.size() / 2.0, g, Color32::WHITE);
        }
    }
    let msg = s(out, "message");
    if !msg.is_empty() {
        let g = p.layout_no_wrap(msg.to_string(), FontId::proportional(w * 0.023), Color32::WHITE);
        let r = egui::Rect::from_center_size(egui::pos2(rect.center().x, rect.top() + w * 0.03 + g.size().y / 2.0 + w * 0.009), g.size() + Vec2::new(w * 0.048, w * 0.018));
        p.rect_filled(r, r.height() / 2.0, Color32::from_black_alpha(190));
        p.galley(r.center() - g.size() / 2.0, g, Color32::WHITE);
    }
    if truthy(&out["black"]) {
        p.rect_filled(rect, 0.0, BLACK);
    }
}

/// Native GPU stage confidence monitor (mirrors ui/stage.html).
pub fn stage_monitor(ui: &mut egui::Ui, st: &Value, lv: &Value, clock: &str, timer_text: Option<String>) {
    let rect = ui.max_rect();
    let p = ui.painter_at(rect);
    p.rect_filled(rect, 0.0, BLACK);
    let w = rect.width();
    let h = rect.height();
    let pad = (w * 0.025).max(16.0);
    let inner = rect.shrink(pad);

    let o = &st["output"];
    let title = {
        let t = s(o, "title");
        if t.is_empty() { "Project Live" } else { t }
    };
    let section = s(o, "section");
    let hide = truthy(&st["black"]) || truthy(&st["slide_hidden"]);
    let now_text = if hide { "" } else { s(o, "text") };
    let next_text = s(o, "next");
    let stage_cfg = &st["stage"];

    // Header: title | section | clock
    let hdr_sz = (w * 0.022).clamp(13.0, 32.0);
    let mut top_y = inner.top();
    p.text(egui::pos2(inner.left(), top_y), Align2::LEFT_TOP, title, FontId::proportional(hdr_sz), hex("#9aa3b5"));
    if truthy(&stage_cfg["section"]) && !section.is_empty() {
        p.text(egui::pos2(inner.center().x, top_y), Align2::CENTER_TOP, section, FontId::new(hdr_sz, FontFamily::Proportional), hex("#ffb020"));
    }
    if truthy(&stage_cfg["clock"]) {
        p.text(egui::pos2(inner.right(), top_y), Align2::RIGHT_TOP, clock, FontId::monospace(hdr_sz), Color32::WHITE);
    }
    top_y += hdr_sz + pad * 0.8;

    // Stage message banner
    if truthy(&st["stage_message"]["on"]) {
        let msg = s(&st["stage_message"], "text");
        if !msg.is_empty() {
            let mg = p.layout_no_wrap(msg.to_string(), FontId::proportional((w * 0.024).clamp(14.0, 30.0)), Color32::WHITE);
            let mr = egui::Rect::from_center_size(egui::pos2(inner.center().x, top_y + mg.size().y / 2.0 + 6.0), Vec2::new(inner.width().min(mg.size().x + 32.0), mg.size().y + 12.0));
            p.rect_filled(mr, 8.0, hex("#ff9f0a").gamma_multiply(0.85));
            p.galley(mr.center() - mg.size() / 2.0, mg, BLACK);
            top_y = mr.bottom() + pad * 0.6;
        }
    }

    // Footer: AI status + progress bar + key + timer
    let ftr_sz = (w * 0.02).clamp(12.0, 26.0);
    let ftr_y = inner.bottom() - ftr_sz;
    if truthy(&stage_cfg["ai"]) {
        let mode = s(lv, "mode");
        let status = s(lv, "status");
        let following = mode == "listen" && status == "following";
        let pos = lv["pos"].as_f64().unwrap_or(0.0);
        let dur = lv["dur"].as_f64().unwrap_or(0.0);
        let ai_txt = if mode == "idle" || mode.is_empty() {
            "AI idle".to_string()
        } else if following {
            format!("AI following · {} / {}", mmss(pos), mmss(dur))
        } else {
            match status {
                "waiting" => "AI waiting for music".into(),
                "identifying" => "AI identifying…".into(),
                "recording" => "Recording".into(),
                _ => "AI listening".into(),
            }
        };
        let ag = p.layout_no_wrap(ai_txt, FontId::proportional(ftr_sz), hex("#6fb1ff"));
        p.galley(egui::pos2(inner.left(), ftr_y), ag.clone(), hex("#6fb1ff"));

        let shift = lv["shift"].as_i64().unwrap_or(0);
        let lk = s(lv, "live_key");
        let bpm = lv["tempo"].as_u64().unwrap_or(0);
        let right_txt = if let Some(tm) = timer_text {
            tm
        } else if following && shift != 0 {
            format!("Key {:+}{}", shift, if bpm > 0 { format!(" · {bpm} BPM") } else { String::new() })
        } else if mode == "listen" && (!lk.is_empty() || bpm > 0) {
            match (lk.is_empty(), bpm > 0) {
                (false, true) => format!("{lk} · {bpm} BPM"),
                (false, false) => lk.to_string(),
                (true, true) => format!("{bpm} BPM"),
                _ => String::new(),
            }
        } else {
            String::new()
        };
        let rg = p.layout_no_wrap(right_txt, FontId::monospace(ftr_sz), Color32::WHITE);
        p.galley(egui::pos2(inner.right() - rg.size().x, ftr_y), rg.clone(), Color32::WHITE);

        let bar_l = inner.left() + ag.size().x + 20.0;
        let bar_r = inner.right() - rg.size().x - 20.0;
        if bar_r > bar_l + 40.0 {
            let bar = egui::Rect::from_min_max(egui::pos2(bar_l, ftr_y + ftr_sz * 0.35), egui::pos2(bar_r, ftr_y + ftr_sz * 0.65));
            p.rect_filled(bar, 4.0, hex("#1c2029"));
            let frac = if following && dur > 0.0 { (pos / dur).clamp(0.0, 1.0) as f32 } else { 0.0 };
            if frac > 0.0 {
                p.rect_filled(egui::Rect::from_min_size(bar.min, Vec2::new(bar.width() * frac, bar.height())), 4.0, hex("#6fb1ff"));
            }
        }
    }

    // Next slide area
    let mut mid_bot = ftr_y - pad;
    if truthy(&stage_cfg["next"]) {
        let next_h = (h * 0.22).clamp(64.0, 180.0);
        let next_top = mid_bot - next_h;
        p.line_segment([egui::pos2(inner.left(), next_top), egui::pos2(inner.right(), next_top)], Stroke::new(1.5, hex("#2a2f3b")));
        let lbl_sz = (w * 0.014).clamp(10.0, 18.0);
        p.text(egui::pos2(inner.left(), next_top + 8.0), Align2::LEFT_TOP, "NEXT", FontId::monospace(lbl_sz), hex("#586072"));
        if !next_text.is_empty() {
            let n_sz = (w * 0.030).clamp(15.0, 42.0);
            let job = egui::text::LayoutJob::simple(next_text.to_string(), FontId::proportional(n_sz), hex("#7d8698"), inner.width());
            p.galley(egui::pos2(inner.left(), next_top + 14.0 + lbl_sz), p.layout_job(job), hex("#7d8698"));
        }
        mid_bot = next_top - pad * 0.8;
    }

    // Current slide text (centered vertically in remaining space)
    if !now_text.is_empty() && mid_bot > top_y + 20.0 {
        let now_sz = (w * 0.052).clamp(22.0, 74.0);
        let job = egui::text::LayoutJob::simple(now_text.to_string(), FontId::new(now_sz, FontFamily::Proportional), Color32::WHITE, inner.width());
        let g = p.layout_job(job);
        let y = (top_y + mid_bot - g.size().y) * 0.5;
        p.galley(egui::pos2(inner.left(), y.max(top_y)), g, Color32::WHITE);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durations_and_names() {
        assert_eq!(parse_duration("5:00"), Some(300));
        assert_eq!(parse_duration("1:02:03"), Some(3723));
        assert_eq!(parse_duration("x"), None);
        assert_eq!(name_and_time("Walk-in 5:00"), ("Walk-in".into(), Some(300)));
        assert_eq!(name_and_time("Sermon"), ("Sermon".into(), None));
        assert_eq!(mmss(-12.0), "−0:12");
        assert_eq!(mmss(3723.0), "1:02:03");
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn displays_are_listed_with_the_main_one_at_the_origin() {
        let d = displays();
        assert!(!d.is_empty() && d[0].pos == [0.0, 0.0] && d[0].size[0] > 0.0, "{:?}", d.iter().map(|x| (&x.name, x.pos, x.size)).collect::<Vec<_>>());
    }

    #[test]
    fn section_colours_match_the_web_ui() {
        assert_eq!(group_color("Pre-Chorus"), hex("#ff9f0a"));
        assert_eq!(group_color("Chorus 2"), hex("#ff375f"));
        assert_eq!(group_color("Verse 1"), hex("#0a84ff"));
        assert_eq!(group_color("Misc"), hex("#8e8e93"));
    }

    #[test]
    fn truthy_and_mmss_edge_cases() {
        assert!(!truthy(&Value::Null));
        assert!(!truthy(&Value::Bool(false)));
        assert!(truthy(&Value::Bool(true)));
        assert!(truthy(&serde_json::json!(1)));
        assert_eq!(mmss(0.0), "0:00");
        assert_eq!(mmss(-65.0), "−1:05");
    }
}
