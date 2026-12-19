// Drone pad: an ambient pad in the song's key, under prayers and transitions. It follows the key
// of the live song (moved by the key the AI hears), or the key the operator picks on the pad grid.
// Six sounds, six chord shapes, reverb and attack; a change crossfades in the same key.
import { app } from '/framework/core.js';
import { esc, ic, panel, prefs, prop, slider, toggle } from '/framework/kit.js';
import { CHORDS, KEYS, SOUNDS, Synth, isMinor, parseKey } from './synth.js';

const synth = new Synth();
const pad = { on: false, auto: false, key: prefs.get('pad.key', 'C'), follow: prefs.get('pad.follow', true), lastAuto: null };
synth.vol = prefs.get('pad.vol', 0.45); synth.warmth = prefs.get('pad.warmth', 0.45);
synth.space = prefs.get('pad.space', 0.35); synth.attack = prefs.get('pad.attack', 1.4);
synth.sound = SOUNDS[prefs.get('pad.sound')] ? prefs.get('pad.sound') : 'warm';
synth.chord = CHORDS[prefs.get('pad.chord')] ? prefs.get('pad.chord') : 'five';

// The key the pad should be in: the live (or followed, or open) song's key, moved by the AI's shift.
function target() {
  const { S, LV } = app, listening = LV.mode === 'listen';
  const s = app.song(S?.live?.song) || (listening && (app.song(LV.song) || app.song(LV.lyric_song)));
  const k = s && parseKey(s.key);
  if (k) {
    const shift = listening && LV.status === 'following' && LV.song === s.id ? (LV.shift || 0) : 0;
    return { key: parseKey(k, shift), shift, from: s.title, minor: isMinor(s.key) };
  }
  const live = listening && parseKey(LV.live_key);
  return live ? { key: live, shift: 0, from: 'live audio' } : null;
}

function setKey(k) {
  if (!KEYS.includes(k)) return;
  const changed = pad.key !== k;
  pad.key = k; prefs.set('pad.key', k);
  if (pad.on && changed) synth.play(k);
  app.render();
}
function setChord(c) { synth.setChord(c); prefs.set('pad.chord', synth.chord); }
function power() {
  pad.on = !pad.on;
  if (pad.on) { synth.setVolume(synth.vol); synth.play(pad.key); } else synth.release(1.1);
  app.render();
}
function toggleAuto() {
  pad.auto = !pad.auto;
  if (pad.auto) {
    pad.follow = true; prefs.set('pad.follow', true); pad.lastAuto = null;
    const t = target();
    if (t) { pad.lastAuto = t.key; setKey(t.key); if (!pad.on) power(); }
  } else if (pad.on) power();
  app.render();
}
function sync() {                                   // follow the song or the AI's key
  if (!pad.follow && !pad.auto) return;
  const t = target();
  if (!t) return;
  if (t.key !== pad.lastAuto) {
    pad.lastAuto = t.key;
    if (['major', 'minor'].includes(synth.chord)) setChord(t.minor ? 'minor' : 'major');   // a third that fits the song
    if (t.key !== pad.key) setKey(t.key);
  }
  if (pad.auto && !pad.on) power();
}

function panelHtml() {
  const t = target();
  const sub = pad.on ? (pad.follow && t ? `Following ${t.from}${t.shift ? ` (${t.shift > 0 ? '+' : ''}${t.shift} st)` : ''}` : 'Playing')
    : t ? `Song key ${t.key}` : 'Pick a key or press Play';
  return panel('Drone pad', `<div class="pad-body">
      <div class="pad-hero"><div class="pad-key ${pad.on ? 'on' : ''}">${esc(pad.key)}</div><div class="pad-sub">${esc(sub)}</div>
        <div class="row-acts"><button type="button" class="btn ${pad.auto ? 'accent' : ''}" data-act="pad.auto" title="Find the key from the music and start the pad by itself">${ic('sparkle', 'sm')}Auto</button>
          <button type="button" class="btn ${pad.on ? 'on' : 'primary'}" data-act="pad.toggle">${ic(pad.on ? 'stop' : 'play', 'sm')}${pad.on ? 'Stop' : 'Play'}</button></div></div>
      <div class="pad-grid" role="group" aria-label="Pad key">${KEYS.map(k => `<button type="button" class="${pad.key === k ? 'sel' : ''} ${t?.key === k ? 'song' : ''} ${pad.on && pad.key === k ? 'live' : ''}"
          data-act="pad.key" data-v="${esc(k)}" aria-pressed="${pad.key === k}"><b>${esc(k)}</b><small>${t?.key === k ? 'Song' : ''}</small></button>`).join('')}</div>
    </div>
    <div class="pad-rows">
      <div class="pad-row"><span>Sound</span><div class="chips">${Object.entries(SOUNDS).map(([id, s]) =>
        `<button type="button" class="chip ${synth.sound === id ? 'sel' : ''}" data-act="pad.sound" data-v="${id}" aria-pressed="${synth.sound === id}">${esc(s.name)}</button>`).join('')}</div></div>
      <div class="pad-row"><span>Chord</span><div class="chips">${Object.entries(CHORDS).map(([id, [name]]) =>
        `<button type="button" class="chip ${synth.chord === id ? 'sel' : ''}" data-act="pad.chord" data-v="${id}" aria-pressed="${synth.chord === id}">${esc(name)}</button>`).join('')}</div></div>
    </div>
    <div class="pad-knobs">
      <div class="prop">${slider('pad.volume', Math.round(synth.vol * 100), { label: 'Volume' })}</div>
      <div class="prop">${slider('pad.warmth', Math.round(synth.warmth * 100), { label: 'Warmth' })}</div>
      <div class="prop">${slider('pad.space', Math.round(synth.space * 100), { label: 'Reverb' })}</div>
      <div class="prop">${slider('pad.attack', synth.attack, { label: 'Fade', min: 0.2, max: 8, step: 0.1, unit: ' s' })}</div>
    </div>
    ${prop('Follow the song’s key', toggle('pad.follow', pad.follow, 'Follow the song key'), 'Crossfades when the song or key changes; Major / Minor follow the song too')}`, '', 'pad-panel');
}

export default {
  id: 'pad', title: 'Drone pad', icon: 'music', order: 4,
  css: '/ui/modules/pad/pad.css',
  about: 'An ambient pad in the song’s key, played on this computer.',
  slots: {
    'sound.panels': panelHtml,
    status: () => `<button type="button" class="pill ${pad.on ? 'purple' : ''}" data-act="pad.toggle" title="Drone pad (P)"><span class="dot"></span>${pad.on ? `Pad · ${esc(pad.key)}` : 'Pad off'}</button>`,
  },
  onState: sync,
  actions: {
    toggle: () => { if (pad.on) pad.auto = false; power(); },
    auto: toggleAuto,
    key: el => setKey(el.dataset.v),
    follow: el => { pad.follow = el.checked; prefs.set('pad.follow', pad.follow); if (pad.follow) { pad.lastAuto = null; sync(); } app.render(); },
    volume: el => { synth.setVolume(el.value / 100); prefs.set('pad.vol', synth.vol); },
    warmth: el => { synth.setWarmth(el.value / 100); prefs.set('pad.warmth', synth.warmth); },
    space: el => { synth.setSpace(el.value / 100); prefs.set('pad.space', synth.space); },
    attack: el => { synth.attack = Number(el.value); prefs.set('pad.attack', synth.attack); },
    sound: el => { synth.setSound(el.dataset.v); prefs.set('pad.sound', synth.sound); app.render(); },
    chord: el => { setChord(el.dataset.v); app.render(); },
  },
  keys: {
    'p': ['Drone pad on / off', () => power()],
    'P': ['Auto pad on / off', toggleAuto],
  },
  palette: () => [
    { label: pad.on ? 'Stop the drone pad' : 'Play the drone pad', hint: 'P', run: power },
    { label: 'Auto pad', hint: '⇧P', run: toggleAuto },
    ...KEYS.map(k => ({ group: 'Drone pad', label: `Pad key: ${k}`, hint: pad.key === k ? 'Active' : '', run: () => { if (!pad.on) power(); setKey(k); } })),
  ],
  init() {
    app.subscribe('live', () => { if (app.on('pad') && (pad.follow || pad.auto)) sync(); });
    app.subscribe('state', () => { if (!app.on('pad') && pad.on) { pad.on = pad.auto = false; synth.release(0.6); } });   // turned off in Settings
  },
};
