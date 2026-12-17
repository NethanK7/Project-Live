//! Ambient drone pad: the same voice as the web UI's Web Audio pad (sub root, two detuned saws,
//! a fifth and an octave, through a low-pass filter that breathes), synthesised on the audio thread.
//! Key changes crossfade: the old voice fades out while the new one fades in.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::f32::consts::TAU;
use std::sync::{Arc, Mutex};

pub const KEYS: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const ATTACK: f32 = 1.4;

/// Song key text ("G", "Bb", "F#m") shifted by `shift` semitones, as one of KEYS.
pub fn parse_key(raw: &str, shift: i32) -> Option<&'static str> {
    let raw = raw.trim();
    let mut chars = raw.chars();
    let letter = chars.next()?.to_ascii_lowercase();
    let base = match letter { 'c' => 0, 'd' => 2, 'e' => 4, 'f' => 5, 'g' => 7, 'a' => 9, 'b' => 11, _ => return None };
    let acc = match chars.next() { Some('#') => 1, Some('b') => -1, _ => 0 };
    Some(KEYS[(base + acc + shift).rem_euclid(12) as usize])
}

struct Voice {
    f0: f32,
    phases: [f32; 5],
    gain: f32,
    fading: Option<f32>, // seconds of fade-out, once released
}

struct Synth {
    voices: Vec<Voice>,
    vol: f32,
    warmth: f32,
    master: f32, // smoothed vol
    lfo: f32,
    lp: [f32; 2], // two one-pole stages = a gentle 12 dB/oct low-pass
}

pub struct Pad {
    pub on: bool,
    pub key: String,
    pub follow: bool,
    pub vol: f32,
    pub warmth: f32,
    pub last_auto: Option<String>,
    synth: Arc<Mutex<Synth>>,
    stream: Option<cpal::Stream>,
    pub error: Option<String>,
}

impl Pad {
    pub fn new(key: String, follow: bool, vol: f32, warmth: f32) -> Self {
        let synth = Synth { voices: vec![], vol, warmth, master: 0.0, lfo: 0.0, lp: [0.0; 2] };
        Pad { on: false, key, follow, vol, warmth, last_auto: None, synth: Arc::new(Mutex::new(synth)), stream: None, error: None }
    }

    fn ensure_stream(&mut self) {
        if self.stream.is_some() {
            return;
        }
        let r = (|| -> Result<cpal::Stream, String> {
            let dev = cpal::default_host().default_output_device().ok_or("no audio output")?;
            let sup = dev.default_output_config().map_err(|e| e.to_string())?;
            if sup.sample_format() != cpal::SampleFormat::F32 {
                // shortcut: only float output (every Mac default device); convert formats if Windows needs it
                return Err(format!("unsupported output format {:?}", sup.sample_format()));
            }
            let cfg = sup.config();
            let (sr, ch) = (cfg.sample_rate as f32, cfg.channels as usize);
            let synth = self.synth.clone();
            let stream = dev
                .build_output_stream::<f32, _, _>(cfg, move |out, _| render(&synth, out, sr, ch), |e| eprintln!("pad audio: {e}"), None)
                .map_err(|e| e.to_string())?;
            stream.play().map_err(|e| e.to_string())?;
            Ok(stream)
        })();
        match r {
            Ok(s) => self.stream = Some(s),
            Err(e) => self.error = Some(e),
        }
    }

    pub fn toggle(&mut self) {
        self.on = !self.on;
        if self.on {
            self.ensure_stream();
            self.start_voice();
        } else {
            self.release(1.1);
        }
    }

    pub fn set_key(&mut self, k: &str) {
        if !KEYS.contains(&k) {
            return;
        }
        let changed = self.key != k;
        self.key = k.to_string();
        if self.on && changed {
            self.release(1.5);
            self.start_voice();
        }
    }

    pub fn set_levels(&mut self, vol: f32, warmth: f32) {
        let (vol, warmth) = (vol.clamp(0.0, 1.0), warmth.clamp(0.0, 1.0));
        self.vol = vol;
        self.warmth = warmth;
        let mut s = self.synth.lock().unwrap();
        s.vol = vol;
        s.warmth = warmth;
    }

    fn start_voice(&mut self) {
        let idx = KEYS.iter().position(|k| *k == self.key).unwrap_or(0) as f32;
        let f0 = 130.8128 * 2f32.powf(idx / 12.0); // C3..B3
        self.synth.lock().unwrap().voices.push(Voice { f0, phases: [0.0; 5], gain: 0.0, fading: None });
    }

    fn release(&mut self, secs: f32) {
        for v in self.synth.lock().unwrap().voices.iter_mut() {
            v.fading.get_or_insert(secs);
        }
    }
}

fn render(synth: &Arc<Mutex<Synth>>, out: &mut [f32], sr: f32, ch: usize) {
    let Ok(mut s) = synth.try_lock() else {
        out.fill(0.0); // the UI holds the lock for a moment: one quiet buffer beats a glitch
        return;
    };
    if s.voices.is_empty() {
        out.fill(0.0);
        return;
    }
    // [frequency ratio, detune cents, level, wave]  0 sine, 1 saw, 2 triangle
    const SPECS: [(f32, f32, f32, u8); 5] = [(0.5, 0.0, 0.42, 0), (1.0, -7.0, 0.16, 1), (1.0, 7.0, 0.16, 1), (1.4983, 3.0, 0.22, 2), (2.0, -4.0, 0.15, 0)];
    let dt = 1.0 / sr;
    for frame in out.chunks_mut(ch) {
        s.master += (s.vol * 0.45 - s.master) * (dt / 0.05).min(1.0);
        s.lfo = (s.lfo + 0.11 * dt) % 1.0;
        let cutoff = 240.0 + s.warmth * 1350.0 + 65.0 * (s.lfo * TAU).sin();
        let a = 1.0 - (-TAU * cutoff * dt).exp();
        let mut x = 0.0;
        for v in s.voices.iter_mut() {
            v.gain = match v.fading {
                Some(f) => (v.gain - dt / f).max(0.0),
                None => (v.gain + dt / ATTACK).min(1.0),
            };
            for (i, &(ratio, cents, level, wave)) in SPECS.iter().enumerate() {
                let f = v.f0 * ratio * 2f32.powf(cents / 1200.0);
                v.phases[i] = (v.phases[i] + f * dt) % 1.0;
                let p = v.phases[i];
                let y = match wave { 0 => (p * TAU).sin(), 1 => 2.0 * p - 1.0, _ => 1.0 - 4.0 * (p - 0.5).abs() };
                x += y * level * v.gain;
            }
        }
        s.lp[0] += a * (x - s.lp[0]);
        s.lp[1] += a * (s.lp[0] - s.lp[1]);
        let y = (s.lp[1] * s.master).clamp(-1.0, 1.0);
        frame.fill(y);
    }
    s.voices.retain(|v| v.fading.is_none() || v.gain > 0.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_parse_and_transpose() {
        assert_eq!(parse_key("G", 0), Some("G"));
        assert_eq!(parse_key("Bb", 2), Some("C"));
        assert_eq!(parse_key("f#m", -1), Some("F"));
        assert_eq!(parse_key("C", -1), Some("B"));
        assert_eq!(parse_key("Db", 0), Some("C#"));
        assert_eq!(parse_key("Gb", 0), Some("F#"));
        assert_eq!(parse_key("Ab", 0), Some("Ab"));
        assert_eq!(parse_key("x", 0), None);
        assert_eq!(parse_key("", 0), None);
    }

    #[test]
    fn set_levels_clamps_range() {
        let mut p = Pad::new("C".into(), true, 0.5, 0.5);
        p.set_levels(1.5, -0.3);
        assert_eq!(p.vol, 1.0);
        assert_eq!(p.warmth, 0.0);
    }

    #[test]
    fn voice_fades_in_then_out_and_is_dropped() {
        let synth = Arc::new(Mutex::new(Synth { voices: vec![], vol: 1.0, warmth: 0.5, master: 0.45, lfo: 0.0, lp: [0.0; 2] }));
        synth.lock().unwrap().voices.push(Voice { f0: 130.8, phases: [0.0; 5], gain: 0.0, fading: None });
        let mut buf = vec![0.0f32; 48_000 * 2];
        render(&synth, &mut buf, 48_000.0, 2); // 1 s
        assert!(buf[90_000..].iter().any(|x| x.abs() > 0.01), "audible after the attack");
        synth.lock().unwrap().voices[0].fading = Some(0.5);
        render(&synth, &mut buf, 48_000.0, 2);
        assert!(synth.lock().unwrap().voices.is_empty(), "released voice is removed once silent");
    }
}
