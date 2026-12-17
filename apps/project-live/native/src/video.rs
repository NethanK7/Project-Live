//! Video on the monitors and output windows. ffmpeg decodes each playing file to RGBA frames at
//! real-time speed on its own thread; the window uploads the newest frame when it repaints.
//! Every view of one file (Preview, Program, the audience window) shares one player, so they stay in step.
//! shortcut: picture only — the video's sound is not played; play it through the desk until this needs audio.

use eframe::egui::{self, Color32, ColorImage, TextureHandle, TextureOptions};
use std::collections::HashMap;
use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

const W: usize = 640;
const H: usize = 360;

struct Player {
    frame: Arc<Mutex<Option<ColorImage>>>,
    stop: Arc<AtomicBool>,
    tex: Option<TextureHandle>,
    used: Instant,
}

impl Drop for Player {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

#[derive(Default)]
pub struct Videos {
    players: HashMap<(String, bool), Player>,
}

impl Videos {
    /// The current frame of `path` as a texture, starting playback on first use. None until the first frame is decoded.
    pub fn texture(&mut self, ctx: &egui::Context, path: &str, looping: bool) -> Option<egui::TextureId> {
        let key = (path.to_string(), looping);
        let p = self.players.entry(key).or_insert_with(|| start(ctx, path, looping));
        p.used = Instant::now();
        if let Some(img) = p.frame.lock().unwrap().take() {
            match &mut p.tex {
                Some(t) => t.set(img, TextureOptions::LINEAR),
                None => p.tex = Some(ctx.load_texture(format!("video:{path}"), img, TextureOptions::LINEAR)),
            }
        }
        p.tex.as_ref().map(|t| t.id())
    }

    /// Stop players nobody has drawn for a second (the video left every screen).
    pub fn prune(&mut self) {
        self.players.retain(|_, p| p.used.elapsed().as_secs_f32() < 1.0);
    }
}

fn start(ctx: &egui::Context, path: &str, looping: bool) -> Player {
    let frame = Arc::new(Mutex::new(None));
    let stop = Arc::new(AtomicBool::new(false));
    let (f, st, ctx, path) = (frame.clone(), stop.clone(), ctx.clone(), path.to_string());
    std::thread::spawn(move || {
        loop {
            let child = Command::new("ffmpeg")
                .args(["-nostdin", "-loglevel", "error", "-re", "-i", &path, "-an", "-vf", &format!("scale={W}:{H}"), "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn();
            let Ok(mut child) = child else { return };
            let mut out = child.stdout.take().unwrap();
            let mut buf = vec![0u8; W * H * 4];
            let mut frames = 0;
            while !st.load(Ordering::Relaxed) && out.read_exact(&mut buf).is_ok() {
                *f.lock().unwrap() = Some(ColorImage::from_rgba_unmultiplied([W, H], &buf));
                frames += 1;
                ctx.request_repaint();
            }
            let _ = child.kill();
            let _ = child.wait();
            // stopped, not looping, or the file gives no frames at all: hold the last frame
            if st.load(Ordering::Relaxed) || !looping || frames == 0 {
                return;
            }
        }
    });
    Player { frame, stop, tex: None, used: Instant::now() }
}

/// Paint a texture to fill `rect` (stretched, like the image thumbnails).
pub fn paint(ui: &egui::Ui, tex: egui::TextureId, rect: egui::Rect) {
    ui.painter_at(rect).image(tex, rect, egui::Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)), Color32::WHITE);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plays_a_clip_and_keeps_looping() {
        let clip = std::env::temp_dir().join("pl-video-test.mp4");
        let ok = Command::new("ffmpeg").args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=1:size=320x180:rate=25"]).arg(&clip).status();
        if !ok.is_ok_and(|s| s.success()) {
            return; // no ffmpeg on this machine: nothing to test
        }
        let ctx = egui::Context::default();
        let mut v = Videos::default();
        let path = clip.to_string_lossy().to_string();
        let t0 = Instant::now();
        let mut first = None;
        while t0.elapsed().as_secs_f32() < 2.5 {
            if let Some(_t) = v.texture(&ctx, &path, true) {
                first.get_or_insert(t0.elapsed().as_secs_f32());
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let first = first.expect("no frame decoded");
        assert!(first < 1.0, "first frame took {first} s");
        // after the 1 s clip ended it looped: frames are still arriving
        let p = v.players.values().next().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(p.frame.lock().unwrap().is_some(), "no new frames after the clip ended");
        v.players.clear(); // drop stops the decoder thread
    }
}
