'use strict';
// Part of the operator window (see main.js for the load order).

// ---- ambient drone pad (Web Audio) ------------------------------------------------------
const PAD_KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const PAD_INDEX = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };
const pad = {
  on: false,
  auto: false,
  key: store.get('pad.key', 'C'),
  follow: store.get('pad.follow', true),
  vol: store.get('pad.vol', 0.45),
  warmth: store.get('pad.warmth', 0.45),
  lastAuto: null,
  ctx: null, master: null, filter: null, voice: null,
};

function parseKey(raw, shift = 0) {
  const m = String(raw || '').trim().match(/^([A-Ga-g][#b]?)/);
  if (!m) return null;
  const baseIdx = PAD_INDEX[m[1].toLowerCase()];
  if (baseIdx == null) return null;
  return PAD_KEYS[(baseIdx + (shift % 12) + 12) % 12];
}

function songPadTarget() {
  const s = (S?.live?.song && song(S.live.song))
    || (LV.mode === 'listen' && LV.song && song(LV.song))
    || (LV.mode === 'listen' && LV.lyric_song && song(LV.lyric_song))
    || (view.kind === 'song' && song(view.id));
  if (s && s.key) {
    const baseKey = parseKey(s.key, 0);
    if (baseKey) {
      const shift = LV.mode === 'listen' && LV.status === 'following' && LV.song === s.id ? (LV.shift || 0) : 0;
      return { baseKey, finalKey: parseKey(baseKey, shift), shift, songTitle: s.title };
    }
  }
  if (LV.mode === 'listen' && LV.live_key) {
    const lk = parseKey(LV.live_key, 0);
    if (lk) return { baseKey: lk, finalKey: lk, shift: 0, songTitle: 'Live audio' };
  }
  return null;
}

function padCutoff() { return 240 + pad.warmth * 1350; }

function ensurePadCtx() {
  if (!pad.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    pad.ctx = new AC();
    pad.filter = pad.ctx.createBiquadFilter();
    pad.filter.type = 'lowpass';
    pad.filter.frequency.value = padCutoff();
    pad.filter.Q.value = 0.7;
    pad.master = pad.ctx.createGain();
    pad.master.gain.value = pad.vol * 0.45;
    // Gentle LFO breathing on the filter
    const lfo = pad.ctx.createOscillator();
    const lfoGain = pad.ctx.createGain();
    lfo.frequency.value = 0.11;
    lfoGain.gain.value = 65;
    lfo.connect(lfoGain).connect(pad.filter.frequency);
    lfo.start();
    pad.filter.connect(pad.master).connect(pad.ctx.destination);
  }
  if (pad.ctx.state === 'suspended') pad.ctx.resume();
}

function startPadVoice(keyName) {
  ensurePadCtx();
  const idx = PAD_KEYS.indexOf(keyName);
  const f0 = 130.8128 * Math.pow(2, (idx >= 0 ? idx : 0) / 12); // C3..B3
  const now = pad.ctx.currentTime;
  const vGain = pad.ctx.createGain();
  vGain.gain.setValueAtTime(0.0001, now);
  vGain.gain.linearRampToValueAtTime(1.0, now + 1.4);
  vGain.connect(pad.filter);

  const specs = [
    [f0 / 2, 'sine', 0, 0.42],          // sub root
    [f0, 'sawtooth', -7, 0.16],         // warm root -
    [f0, 'sawtooth', 7, 0.16],          // warm root +
    [f0 * 1.4983, 'triangle', 3, 0.22], // fifth
    [f0 * 2, 'sine', -4, 0.15],         // octave shimmer
  ];
  const oscs = specs.map(([freq, type, detune, gain]) => {
    const o = pad.ctx.createOscillator();
    const g = pad.ctx.createGain();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    g.gain.value = gain;
    o.connect(g).connect(vGain);
    o.start(now);
    return o;
  });
  return { gain: vGain, oscs };
}

function stopPadVoice(voice, fadeSec = 1.4) {
  if (!voice || !pad.ctx) return;
  const now = pad.ctx.currentTime;
  voice.gain.gain.cancelScheduledValues(now);
  voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now);
  voice.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
  setTimeout(() => {
    voice.oscs.forEach(o => { try { o.stop(); o.disconnect(); } catch (_) {} });
    try { voice.gain.disconnect(); } catch (_) {}
  }, (fadeSec + 0.15) * 1000);
}

function renderPadStatus() {
  const pill = $('#padPill');
  if (!pill) return;
  pill.classList.toggle('on', pad.on);
  $('#padPillText').textContent = pad.on ? `Pad · ${pad.key}` : 'Pad off';
}

function setPadKey(k) {
  if (!PAD_KEYS.includes(k)) return;
  const changed = pad.key !== k;
  pad.key = k;
  store.set('pad.key', k);
  if (pad.on && (changed || !pad.voice)) {
    if (pad.voice) stopPadVoice(pad.voice, 1.5);
    pad.voice = startPadVoice(k);
  }
  renderPadStatus();
  if (tab === 'pad') renderInspector();
}

function togglePad() {
  pad.on = !pad.on;
  if (pad.on) {
    ensurePadCtx();
    pad.master.gain.setTargetAtTime(pad.vol * 0.45, pad.ctx.currentTime, 0.05);
    pad.voice = startPadVoice(pad.key);
  } else {
    stopPadVoice(pad.voice, 1.1);
    pad.voice = null;
  }
  renderPadStatus();
  if (tab === 'pad') renderInspector();
}

function toggleAutoPad() {
  pad.auto = !pad.auto;
  if (pad.auto) {
    pad.follow = true; store.set('pad.follow', true); pad.lastAuto = null;
    const t = songPadTarget();
    if (t && t.finalKey) {
      pad.lastAuto = t.finalKey;
      setPadKey(t.finalKey);
      if (!pad.on) togglePad();
    }
  } else if (pad.on) {
    togglePad();
  }
  if (tab === 'pad') renderInspector();
}

function syncPadAuto() {
  if (!pad.follow && !pad.auto) return;
  const t = songPadTarget();
  if (t && t.finalKey) {
    if (t.finalKey !== pad.lastAuto) {
      pad.lastAuto = t.finalKey;
      if (t.finalKey !== pad.key) setPadKey(t.finalKey);
    }
    if (pad.auto && !pad.on) togglePad();
  }
}
