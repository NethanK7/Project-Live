// Drone pad › the synthesiser (Web Audio): a warm root, fifth and octave through a breathing low-pass.
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const INDEX = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };

// "G", "g#m", "Bb major" -> a pad key, moved by `shift` semitones; null if it is not a key.
export function parseKey(raw, shift = 0) {
  const m = String(raw || '').trim().match(/^([A-Ga-g][#b]?)/);
  const i = m && INDEX[m[1].toLowerCase()];
  return i == null ? null : KEYS[(i + (shift % 12) + 12) % 12];
}

export class Synth {
  constructor() { this.ctx = this.master = this.filter = this.voice = null; this.vol = 0.45; this.warmth = 0.45; }
  cutoff() { return 240 + this.warmth * 1350; }

  ensure() {
    if (!this.ctx) {
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.filter = c.createBiquadFilter();
      this.filter.type = 'lowpass'; this.filter.frequency.value = this.cutoff(); this.filter.Q.value = 0.7;
      this.master = c.createGain(); this.master.gain.value = this.vol * 0.45;
      const lfo = c.createOscillator(), depth = c.createGain();          // slow breathing on the filter
      lfo.frequency.value = 0.11; depth.gain.value = 65;
      lfo.connect(depth).connect(this.filter.frequency); lfo.start();
      this.filter.connect(this.master).connect(c.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  play(key, fade = 1.4) {
    this.ensure();
    const c = this.ctx, now = c.currentTime;
    const f0 = 130.8128 * Math.pow(2, Math.max(0, KEYS.indexOf(key)) / 12);   // C3..B3
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, now); gain.gain.linearRampToValueAtTime(1, now + fade);
    gain.connect(this.filter);
    const oscs = [[f0 / 2, 'sine', 0, 0.42], [f0, 'sawtooth', -7, 0.16], [f0, 'sawtooth', 7, 0.16], [f0 * 1.4983, 'triangle', 3, 0.22], [f0 * 2, 'sine', -4, 0.15]]
      .map(([freq, type, detune, g]) => {
        const o = c.createOscillator(), v = c.createGain();
        o.type = type; o.frequency.value = freq; o.detune.value = detune; v.gain.value = g;
        o.connect(v).connect(gain); o.start(now);
        return o;
      });
    this.release();
    this.voice = { gain, oscs };
  }

  release(fade = 1.4) {
    const v = this.voice; this.voice = null;
    if (!v) return;
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), now);
    v.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
    setTimeout(() => { v.oscs.forEach(o => { try { o.stop(); o.disconnect(); } catch { /* already stopped */ } }); v.gain.disconnect(); }, (fade + 0.15) * 1000);
  }

  setVolume(v) { this.vol = v; if (this.ctx) this.master.gain.setTargetAtTime(v * 0.45, this.ctx.currentTime, 0.05); }
  setWarmth(w) { this.warmth = w; if (this.ctx) this.filter.frequency.setTargetAtTime(this.cutoff(), this.ctx.currentTime, 0.05); }
}
