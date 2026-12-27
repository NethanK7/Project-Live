// Drone pad › the synthesiser (Web Audio). A sound is a stack of oscillators per chord note, through a
// breathing low-pass, into a dry path and a reverb (a generated hall impulse). Changing key, sound or
// chord crossfades from the old voice to the new one over the attack time.
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const INDEX = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };

// each: [frequency multiple, wave, detune (cents), gain] per chord note; q: filter resonance; lfo: breathing rate (Hz)
export const SOUNDS = {
  warm: { name: 'Warm', q: 0.7, lfo: 0.11, oscs: [[0.5, 'sine', 0, 0.35], [1, 'sawtooth', -7, 0.12], [1, 'sawtooth', 7, 0.12], [2, 'sine', -4, 0.1]] },
  shimmer: { name: 'Shimmer', q: 0.5, lfo: 0.23, bright: 1.8, oscs: [[1, 'triangle', -5, 0.16], [2, 'sine', 6, 0.12], [3, 'sine', -3, 0.06], [4, 'sine', 4, 0.05]] },
  strings: { name: 'Strings', q: 0.9, lfo: 0.17, bright: 1.4, oscs: [[1, 'sawtooth', -12, 0.09], [1, 'sawtooth', -4, 0.09], [1, 'sawtooth', 5, 0.09], [1, 'sawtooth', 13, 0.09]] },
  organ: { name: 'Organ', q: 0.4, lfo: 0.05, bright: 1.6, oscs: [[0.5, 'sine', 0, 0.2], [1, 'sine', 0, 0.2], [2, 'sine', 0, 0.12], [3, 'sine', 0, 0.06], [4, 'sine', 0, 0.04]] },
  choir: { name: 'Choir', q: 4.5, lfo: 0.3, bright: 0.9, oscs: [[1, 'sawtooth', -9, 0.1], [1, 'triangle', 9, 0.16], [2, 'triangle', 0, 0.06]] },
  sub: { name: 'Sub', q: 0.6, lfo: 0.07, bright: 0.5, oscs: [[0.5, 'sine', 0, 0.5], [1, 'triangle', 0, 0.12]] },
};
export const CHORDS = {
  five: ['Root + 5th', [0, 7, 12]], major: ['Major', [0, 4, 7, 12]], minor: ['Minor', [0, 3, 7, 12]],
  sus2: ['Sus2', [0, 2, 7, 12]], sus4: ['Sus4', [0, 5, 7, 12]], add9: ['Add9', [0, 4, 7, 14]],
};

// "G", "g#m", "Bb major" -> a pad key, moved by `shift` semitones; null if it is not a key.
export function parseKey(raw, shift = 0) {
  const m = String(raw || '').trim().match(/^([A-Ga-g][#b]?)/);
  const i = m && INDEX[m[1].toLowerCase()];
  return i == null ? null : KEYS[(i + (shift % 12) + 12) % 12];
}
// "Am", "g#m", "E minor" -> true
export const isMinor = raw => /^[A-Ga-g][#b]?\s*(m(?!aj)|min)/i.test(String(raw || '').trim());

function hall(c, seconds = 3.2) {
  const n = Math.round(c.sampleRate * seconds), buf = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6);
  }
  return buf;
}

export class Synth {
  constructor() {
    this.ctx = this.master = this.filter = this.voice = null;
    this.vol = 0.45; this.warmth = 0.45; this.space = 0.35; this.attack = 1.4;
    this.sound = 'warm'; this.chord = 'five';
  }
  cutoff() { return (240 + this.warmth * 1350) * (SOUNDS[this.sound].bright || 1); }

  ensure() {
    if (!this.ctx) {
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.filter = c.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.master = c.createGain(); this.master.gain.value = this.vol * 0.45;
      this.lfo = c.createOscillator(); this.depth = c.createGain();            // slow breathing on the filter
      this.depth.gain.value = 65;
      this.lfo.connect(this.depth).connect(this.filter.frequency); this.lfo.start();
      this.dry = c.createGain(); this.wet = c.createGain();
      const verb = c.createConvolver(); verb.buffer = hall(c);
      this.filter.connect(this.dry).connect(this.master);
      this.filter.connect(verb).connect(this.wet).connect(this.master);
      this.master.connect(c.destination);
      this.tone();
      this.setSpace(this.space);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  tone() {
    const s = SOUNDS[this.sound], t = this.ctx.currentTime;
    this.filter.Q.setTargetAtTime(s.q, t, 0.1);
    this.filter.frequency.setTargetAtTime(this.cutoff(), t, 0.1);
    this.lfo.frequency.setTargetAtTime(s.lfo, t, 0.1);
  }

  play(key, fade = this.attack) {
    this.ensure();
    this.tone();
    const c = this.ctx, now = c.currentTime;
    const f0 = 130.8128 * Math.pow(2, Math.max(0, KEYS.indexOf(key)) / 12);   // C3..B3
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, now); gain.gain.linearRampToValueAtTime(1, now + fade);
    gain.connect(this.filter);
    const notes = CHORDS[this.chord][1], spread = 1 / Math.sqrt(notes.length / 2);   // more notes: each a little quieter
    const oscs = notes.flatMap(n => SOUNDS[this.sound].oscs.map(([mult, type, detune, g]) => {
      const o = c.createOscillator(), v = c.createGain();
      o.type = type; o.frequency.value = f0 * mult * Math.pow(2, n / 12); o.detune.value = detune; v.gain.value = g * spread * (n ? 0.8 : 1);
      o.connect(v).connect(gain); o.start(now);
      return o;
    }));
    this.release(fade);
    this.voice = { gain, oscs, key };
  }

  release(fade = this.attack) {
    const v = this.voice; this.voice = null;
    if (!v) return;
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), now);
    v.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
    setTimeout(() => { v.oscs.forEach(o => { try { o.stop(); o.disconnect(); } catch { /* already stopped */ } }); v.gain.disconnect(); }, (fade + 0.15) * 1000);
  }

  // a new sound or chord while playing: crossfade to it in the same key
  setSound(s) { if (SOUNDS[s]) { this.sound = s; if (this.voice) this.play(this.voice.key, Math.min(1.2, this.attack)); } }
  setChord(ch) { if (CHORDS[ch]) { this.chord = ch; if (this.voice) this.play(this.voice.key, Math.min(1.2, this.attack)); } }
  setVolume(v) { this.vol = v; if (this.ctx) this.master.gain.setTargetAtTime(v * 0.45, this.ctx.currentTime, 0.05); }
  setWarmth(w) { this.warmth = w; if (this.ctx) this.filter.frequency.setTargetAtTime(this.cutoff(), this.ctx.currentTime, 0.05); }
  setSpace(x) {                                                   // dry / reverb balance (equal power)
    this.space = x;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.dry.gain.setTargetAtTime(Math.cos(x * Math.PI / 2), t, 0.05);
    this.wet.gain.setTargetAtTime(Math.sin(x * Math.PI / 2) * 1.4, t, 0.05);
  }
}
