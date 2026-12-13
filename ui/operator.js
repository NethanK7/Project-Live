// Project Live operator window.
// Everything shown here comes from the engine over one WebSocket:
//   library  songs, playlists, media           (when they change)
//   state    slides, layers, theme, timers...  (on every change)
//   live     audio level and AI status         (about 5 times a second)
//   lights   fixture colours                   (10 times a second)
import { connect } from '/ui/ws.js';

// ---- helpers ------------------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (name, cls = '') => `<svg class="ic ${cls}"><use href="#i-${name}"/></svg>`;
const base = p => String(p).split('/').pop();
function mmss(t) {
  const neg = t < 0; t = Math.abs(Math.round(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (neg ? '−' : '') + (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(s).padStart(2, '0');
}
function parseDuration(v) {
  const p = String(v).trim().split(':').map(Number);
  if (p.some(isNaN)) return null;
  return p.reduce((a, x) => a * 60 + x, 0);
}
const store = {
  get(k, d) { try { const v = localStorage.getItem('pl.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pl.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};
const GROUPS = [['pre-chorus', '#ff9f0a'], ['chorus', '#ff375f'], ['bridge', '#bf5af2'], ['verse', '#0a84ff'],
  ['intro', '#64d2ff'], ['outro', '#64d2ff'], ['ending', '#64d2ff'], ['tag', '#ffd60a']];
const groupColor = name => (GROUPS.find(([k]) => String(name).toLowerCase().includes(k)) || [0, '#8e8e93'])[1];
const PRESETS = [['aurora', 'Aurora'], ['sunset', 'Sunset'], ['deep', 'Deep'], ['forest', 'Forest'], ['none', 'Black']];
const AI_STATUS = { waiting: 'Waiting for music', identifying: 'Identifying…', following: 'Following' };

// ---- state ----------------------------------------------------------------------
let L = { songs: [], playlists: { active: null, lists: [] }, media: [] };
let S = null, LV = { mode: 'idle' }, RGB = [];
let view = store.get('view', { kind: 'song', id: null });
let tab = store.get('tab', 'show');
let clickTarget = store.get('click', 'live');
let query = '', lastLive = null, lastLog = null, editing = null, arrangement = [];
const pl = window.pl || null;

// These parts are re-rendered from engine updates (14 a second while listening). Replacing the DOM
// between mousedown and mouseup loses the click, so only touch it when the markup really changed.
const domHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
for (const id of ['songBar', 'plSelect', 'playlist', 'library', 'mediaMini', 'doc', 'insp', 'inputs']) {
  let last = null;
  Object.defineProperty(document.getElementById(id), 'innerHTML', {
    get() { return domHTML.get.call(this); },
    set(v) { if (v !== last) { last = v; domHTML.set.call(this, v); } },
  });
}
if (pl) document.documentElement.classList.add(pl.shell || 'desktop');

const send = connect(onMessage, ok => {
  $('#conn').classList.toggle('ok', ok);
  $('#conn').title = ok ? 'Connected to the engine' : 'Reconnecting to the engine…';
});

const song = id => L.songs.find(s => s.id === id);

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
const mediaItem = id => L.media.find(m => m.id === id);
const activePl = () => L.playlists.lists.find(p => p.id === L.playlists.active) || L.playlists.lists[0];

function onMessage(m) {
  if (m.type === 'library') { L = m; if (!S) return; renderSidebar(); renderDoc(); renderInspector(); renderSongBar(); }
  else if (m.type === 'state') { S = m; onState(); }
  else if (m.type === 'live') { LV = m; renderLive(); }
  else if (m.type === 'lights') { RGB = m.rgb; renderRig(); }
}

function onState() {
  if (S.live.song && S.live.song !== lastLive && view.kind === 'song') view = { kind: 'song', id: S.live.song };
  lastLive = S.live.song;
  if (view.kind === 'song' && !song(view.id)) view = { kind: 'song', id: (activePl()?.items.find(i => i.type === 'song') || {}).id || L.songs[0]?.id || null };
  if (S.audio.mode === 'idle' && LV.mode !== 'monitor') LV = { mode: 'idle' };
  const newest = S.log[0];
  if (lastLog !== null && newest && newest !== lastLog && JSON.stringify(newest) !== JSON.stringify(lastLog)
      && (newest.kind === 'warn')) toast(newest.text, 'warn');
  lastLog = newest || lastLog || {};
  $('#ver').textContent = `v${S.version || ''}`;
  renderToolbar(); renderSongBar(); renderSidebar(); renderDoc(); renderMonitors(); renderInspector(); renderDock(); renderLive(); syncPadAuto();
}

// ---- toolbar ----------------------------------------------------------------------
function renderToolbar() {
  $$('#mode button').forEach(b => b.classList.toggle('sel', b.dataset.v === S.mode));
  $$('#clickTarget button').forEach(b => b.classList.toggle('sel', b.dataset.v === clickTarget));
  $('#tbPlaylist').textContent = activePl() ? '· ' + activePl().name : '';
}

function renderSongBar() {
  const bar = $('#songBar');
  if (!bar || !S) return;
  const s = song(S.live.song) || (LV.mode === 'listen' && LV.song && song(LV.song))
    || (LV.mode === 'listen' && LV.lyric_song && song(LV.lyric_song))
    || (view.kind === 'song' && song(view.id));
  if (!s || !s.n_slides) {
    bar.innerHTML = '<span class="sb-empty">No song active</span>';
    return;
  }
  const activeSlide = S.live.song === s.id ? S.live.slide
    : (LV.mode === 'listen' && LV.lyric_song === s.id && LV.lyric_slide != null ? LV.lyric_slide : null);
  const preSlide = S.preview?.song === s.id ? S.preview.slide : null;
  let curSec = '';
  const segs = [];
  s.sections.forEach((sec, si) => {
    const col = groupColor(sec.name);
    sec.slides.forEach((sl, j) => {
      if (sl.i === activeSlide) curSec = sec.name;
      const cls = ['sb-seg'];
      if (si > 0 && j === 0) cls.push('gap');
      if (activeSlide != null && sl.i < activeSlide) cls.push('past');
      if (sl.i === activeSlide) cls.push('now');
      else if (sl.i === preSlide) cls.push('pre');
      segs.push(`<div class="${cls.join(' ')}" style="--c:${col}" data-song="${esc(s.id)}" data-i="${sl.i}" title="Slide ${sl.i + 1} · ${esc(sec.name)}"></div>`);
    });
  });
  const f = LV.mode === 'listen' && LV.status === 'following' && LV.song === s.id && LV.dur;
  const posText = (activeSlide != null ? `Slide ${activeSlide + 1} / ${s.n_slides}` : `${s.n_slides} slides`)
    + (f ? ` · ${mmss(LV.pos)} / ${mmss(LV.dur)}` : '')
    + (LV.mode === 'listen' && LV.live_key ? ` · ${LV.live_key}` : '')
    + (LV.mode === 'listen' && LV.tempo ? ` · ${LV.tempo} BPM` : '');
  bar.innerHTML = `<span class="sb-title">${esc(s.title)}</span>`
    + (curSec ? `<span class="sb-sec" style="--c:${groupColor(curSec)}"><i></i>${esc(curSec)}</span>` : '')
    + `<div class="sb-track">${segs.join('')}</div>`
    + '<span class="sb-pos"></span>';
  bar.querySelector('.sb-pos').textContent = posText;   // the clock ticks every second: update it in place
}

// ---- sidebar ------------------------------------------------------------------------
function renderSidebar() {
  const p = activePl();
  $('#plSelect').innerHTML = L.playlists.lists.map(x => `<option value="${esc(x.id)}" ${x.id === p?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const liveSong = S?.live.song;
  $('#playlist').innerHTML = (p?.items || []).map((it, i) => {
    if (it.type === 'header') return `<li class="row header" draggable="true" data-idx="${i}"><span class="t">${esc(it.text)}</span>
      <span class="end"><button class="mini hov" data-act="rm" title="Remove">${ic('x', 'sm')}</button></span></li>`;
    if (it.type === 'media') {
      const m = mediaItem(it.id); if (!m) return '';
      const on = S?.media_layer?.id === m.id;
      return `<li class="row ${on ? 'live-row' : ''}" draggable="true" data-idx="${i}" data-media="${esc(m.id)}" tabindex="0">
        ${ic(m.kind === 'video' ? 'video' : 'photo')}<span class="t">${esc(m.name)}</span>
        <span class="end">${on ? '<span class="pill live nohov">ON</span>' : ''}<button class="mini hov" data-act="rm" title="Remove from playlist">${ic('x', 'sm')}</button></span></li>`;
    }
    const s = song(it.id); if (!s) return '';
    const sel = view.kind === 'song' && view.id === s.id;
    const next = LV.mode === 'listen' && LV.expect === s.id && liveSong !== s.id;
    return `<li class="row ${sel ? 'sel' : ''} ${liveSong === s.id ? 'live-row' : ''}" draggable="true" data-idx="${i}" data-song="${esc(s.id)}" tabindex="0">
      ${ic('music')}<span class="t">${esc(s.title)}</span>
      <span class="end nohov">${liveSong === s.id ? '<span class="pill live">LIVE</span>' : next ? '<span class="pill ai">NEXT</span>' : ''}</span>
      <span class="end"><button class="mini hov" data-act="rm" title="Remove from playlist">${ic('x', 'sm')}</button></span></li>`;
  }).join('') || '<li class="empty-hint">Drag songs or media here, or press + on a song below.</li>';

  const q = query.trim().toLowerCase();
  const songs = L.songs.filter(s => !q || s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q) || s.text.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title));
  $('#library').innerHTML = songs.map(s => {
    const sel = view.kind === 'song' && view.id === s.id;
    return `<li class="row ${sel ? 'sel' : ''}" draggable="true" data-song="${esc(s.id)}" tabindex="0" title="${esc(s.artist)}">
      ${ic('music')}<span class="t">${esc(s.title)}</span>
      <span class="end nohov">${s.learned ? `<span class="muted" title="Learned from a recording">${ic('sparkle', 'sm')}</span>` : ''}</span>
      <span class="end"><button class="mini hov" data-act="add" title="Add to playlist">${ic('plus', 'sm')}</button></span></li>`;
  }).join('') || `<li class="empty-hint">${q ? 'No songs match.' : 'No songs yet. Press + to write one.'}</li>`;

  $('#mediaMini').innerHTML = L.media.slice(0, 9).map(m => thumb(m, 'mini')).join('')
    || '<div class="empty-hint" style="grid-column:1/-1">Add images and videos for backgrounds and cues.</div>';
}

function thumb(m, cls = '') {
  const on = S?.media_layer?.id === m.id;
  const src = `/media/${encodeURIComponent(m.id)}`;
  return `<div class="thumb ${cls} ${on ? 'on' : ''}" draggable="true" data-media="${esc(m.id)}" title="${esc(m.name)}" tabindex="0" role="button">
    ${m.kind === 'video' ? `<video src="${src}#t=1" muted preload="metadata" playsinline></video>` : `<img src="${src}" alt="" loading="lazy">`}
    <span class="kind">${ic(m.kind === 'video' ? 'video' : 'photo', 'sm')}</span></div>`;
}

// ---- main document (slides or media) -----------------------------------------------------
function renderDoc() {
  const doc = $('#doc');
  if (view.kind === 'media') return renderMediaDoc(doc);
  const s = song(view.id);
  if (!s) {
    doc.innerHTML = `<div class="blank">${ic('music')}<h2>No song selected</h2><p>Pick a song in the sidebar, write a new one, or import lyric files.</p>
      <div style="display:flex;gap:8px"><button class="btn primary" data-do="new">${ic('plus')}New Song</button><button class="btn" data-do="import">${ic('import')}Import</button></div></div>`;
    return;
  }
  const rec = S.audio.mode === 'record' && S.audio.song === s.id;
  const cues = {};
  s.cues.forEach(c => (cues[c.slide] = cues[c.slide] || []).push(mmss(c.t)));
  const P = S.preview, bg = S.theme.bg.startsWith('media:') ? 'none' : S.theme.bg;
  const inPl = (activePl()?.items || []).some(i => i.type === 'song' && i.id === s.id);
  doc.innerHTML = `
    <div class="doc-head">
      <h1>${esc(s.title)}</h1>
      <span class="meta">
        ${s.key ? `<span class="pill">Key ${esc(s.key)}</span>` : ''}${s.bpm ? `<span class="pill">${esc(s.bpm)} BPM</span>` : ''}
        ${s.ccli ? `<span class="pill">CCLI ${esc(s.ccli)}</span>` : ''}
        ${s.learned ? `<span class="pill ok" title="The app can recognise this song from its music">${ic('sparkle', 'sm')}Learned · ${mmss(s.duration)} · ${s.cues.length} cues</span>`
                    : '<span class="pill" title="Found by its lyrics. Record it once to also recognise the music.">Lyrics only</span>'}
      </span>
      <span class="grow"></span>
      ${inPl ? '' : `<button class="btn sm" data-do="addpl">${ic('plus', 'sm')}Playlist</button>`}
      <button class="btn sm ${rec ? 'on' : ''}" data-do="teach" style="${rec ? 'background:var(--red)' : ''}" title="Record the band playing this song so the app learns its music">${ic('record', 'sm')}${rec ? 'Stop & Save' : 'Teach'}</button>
      <button class="btn sm" data-do="edit">${ic('edit', 'sm')}Edit</button>
      <button class="btn sm plain" data-do="delete" title="Delete song">${ic('trash', 'sm')}</button>
    </div>
    <div class="doc-sub">${esc(s.artist)}${rec ? ' · <b style="color:var(--red)">Recording: click each slide as it is sung</b>' : ''}</div>
    ${s.sections.map(sec => `
      <div class="group"><div class="group-name" style="--c:${groupColor(sec.name)}"><i></i>${esc(sec.name)}</div>
      <div class="slides">${sec.slides.map(sl => {
        const live = S.live.song === s.id && S.live.slide === sl.i;
        const pre = !live && P && P.song === s.id && P.slide === sl.i;
        return `<div class="card ${live ? 'live' : ''} ${live && S.slide_hidden ? 'hidden-live' : ''} ${pre ? 'pre' : ''} ${pre && P.by === 'ai' ? 'ai' : ''}"
            style="--c:${groupColor(sec.name)}" data-i="${sl.i}" tabindex="0" role="button" aria-label="Slide ${sl.i + 1}${live ? ', on Program' : pre ? ', in Preview' : ''}">
          ${live ? '<span class="badge">LIVE</span>' : pre ? '<span class="badge">NEXT</span>' : ''}
          <div class="face bg-${esc(bg)}">${esc(sl.text)}</div>
          <div class="foot"><span class="n">${sl.i + 1}</span><span class="s">${esc(sec.name)}</span>${cues[sl.i] ? `<span class="cue">${cues[sl.i].join(' ')}</span>` : ''}</div>
        </div>`;
      }).join('')}</div></div>`).join('') || `<div class="blank"><h2>No slides yet</h2><p>Press Edit to add lyrics.</p></div>`}`;
}

function renderMediaDoc(doc) {
  doc.innerHTML = `<div class="doc-head"><h1>Media</h1><span class="grow"></span><button class="btn sm primary" data-do="addmedia">${ic('plus', 'sm')}Add Media</button></div>
    <div class="doc-sub">Click to play on Program. Set any item as the background behind the lyrics.</div>
    ${L.media.length ? `<div class="media-grid" style="margin-top:14px">${L.media.map(m => `
      <div class="media-card ${S.media_layer?.id === m.id ? 'on' : ''}">${thumb(m)}
        <div class="foot"><span class="t">${esc(m.name)}</span>
          <button class="btn sm" data-bg="${esc(m.id)}" title="Use behind the lyrics">${S.theme.bg === 'media:' + m.id ? ic('check', 'sm') : ''}Background</button>
          <button class="btn sm plain" data-rm-media="${esc(m.id)}" title="Remove from Project Live (the file is not deleted)">${ic('trash', 'sm')}</button></div></div>`).join('')}</div>`
    : `<div class="blank">${ic('photo')}<h2>No media yet</h2><p>Images and videos are played from where they are on disk.</p></div>`}`;
}

// ---- monitors and layers ----------------------------------------------------------------
function renderMonitors() {
  const P = S.preview, po = S.preview_output, o = S.output;
  $('#preInfo').textContent = P ? `${P.by === 'ai' ? 'AI suggests · ' : ''}${po.title} · ${po.section} · ${P.slide + 1}` : 'Nothing staged';
  $('#pgmInfo').textContent = S.black ? 'Faded to black' : o.title ? `${o.title} · ${o.section} · ${o.index + 1}/${o.count}${S.slide_hidden ? ' (text cleared)' : ''}`
    : o.media ? 'Media' : 'Empty';
  $('#take').disabled = !P;
  const on = (id, v) => $(id).classList.toggle('on', !!v);
  on('#lySlide', o.text && !S.slide_hidden); on('#lyMedia', S.media_layer); on('#lyProps', S.props.logo || S.props.timer);
  on('#lyMsg', S.message.on); on('#lyLogo', S.props.logo); on('#lyBlack', S.black);
}

// ---- inspector ---------------------------------------------------------------------------
function renderInspector() {
  if (!S) return;
  $$('#tabs button').forEach(b => b.classList.toggle('sel', b.dataset.v === tab));
  const a = document.activeElement;
  if (a && $('#insp').contains(a) && a.matches('input:not([type=checkbox]), textarea, select')) return;  // never fight the operator's typing
  const top = $('#insp').scrollTop;
  $('#insp').innerHTML = { show: inspShow, messages: inspMessages, lights: inspLights, pad: inspPad, ai: inspAI }[tab]();
  $('#insp').scrollTop = top;
  $$('#insp input[type=range]').forEach(r => r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%'));
  renderRig(); renderLive(); renderPadStatus(); tick();
}

const sel = (cond) => cond ? 'sel' : '';
const segHtml = (key, opts, cur, attr = 'data-theme') => `<div class="seg sm">${opts.map(([v, label]) =>
  `<button ${attr}="${key}" data-v="${esc(v)}" class="${sel(String(cur) === String(v))}">${esc(label)}</button>`).join('')}</div>`;
const sw = (cmd, key, v, cls, cur, title, inner = '') => `<button class="sw ${cls} ${sel(cur === v)}" ${cmd}="${key}" data-v="${esc(v)}" title="${esc(title)}" aria-label="${esc(title)}">${inner}</button>`;

function inspShow() {
  const t = S.theme;
  const mediaSw = L.media.map(m => sw('data-theme', 'bg', 'media:' + m.id, '', t.bg, m.name,
    m.kind === 'video' ? `<video src="/media/${encodeURIComponent(m.id)}#t=1" muted preload="metadata"></video>` : `<img src="/media/${encodeURIComponent(m.id)}" alt="">`)).join('');
  const colors = ['#ffffff', '#fff3c4', '#cfe8ff', '#ffd1dc', '#111111'];
  const ml = S.media_layer && mediaItem(S.media_layer.id);
  return `
  <div class="box"><div class="box-title">THEME</div><div class="panel">
    <div class="prow col"><span>Background</span><div class="swatches">${PRESETS.map(([v, n]) => sw('data-theme', 'bg', v, 'bg-' + v, t.bg, n)).join('')}${mediaSw}
      <button class="sw" data-do="addmedia" title="Add an image or video background" style="display:flex;align-items:center;justify-content:center;background:var(--fill)">${ic('plus', 'sm')}</button></div></div>
    <div class="prow"><span>Font</span><select class="field" style="width:150px" data-theme-select="font">${[['system', 'SF Pro'], ['serif', 'New York'], ['rounded', 'SF Rounded'], ['condensed', 'Condensed'], ['mono', 'SF Mono']]
      .map(([v, n]) => `<option value="${v}" ${t.font === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="prow"><span>Size</span>${segHtml('size', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], t.size)}</div>
    <div class="prow"><span>Position</span>${segHtml('align', [['top', 'Top'], ['center', 'Centre'], ['lower', 'Lower third']], t.align)}</div>
    <div class="prow"><span>Colour</span><div class="colors">${colors.map(c => `<button data-theme="color" data-v="${c}" class="${sel(t.color === c)}" style="background:${c}" aria-label="Text colour ${c}"></button>`).join('')}</div></div>
    <div class="prow"><span>Shadow</span><input type="checkbox" class="switch" data-theme-check="shadow" ${t.shadow ? 'checked' : ''} aria-label="Text shadow"></div>
    <div class="prow"><span>All caps</span><input type="checkbox" class="switch" data-theme-check="caps" ${t.caps ? 'checked' : ''} aria-label="All caps"></div>
    <div class="prow"><span>Transition</span>${segHtml('transition', [['fade', 'Fade'], ['cut', 'Cut']], t.transition)}</div>
  </div></div>
  <div class="box"><div class="box-title">MEDIA LAYER</div><div class="panel">
    <div class="prow"><span>${ml ? esc(ml.name) : '<span class="sub">Nothing playing</span>'}</span>${ml ? `<button class="btn sm" data-clear="media">Stop</button>` : `<button class="btn sm" data-do="mediaview">Browse</button>`}</div>
  </div></div>
  <div class="box"><div class="box-title">STAGE DISPLAY<button class="btn" data-do="openstage">Open</button></div><div class="panel">
    ${[['next', 'Next slide'], ['clock', 'Clock'], ['section', 'Section name'], ['ai', 'AI status']].map(([k, n]) =>
      `<div class="prow"><span>${n}</span><input type="checkbox" class="switch" data-stage="${k}" ${S.stage[k] ? 'checked' : ''} aria-label="${n}"></div>`).join('')}
    <div class="prow"><span>Timer</span><select class="field" style="width:150px" data-stage-timer>
      <option value="">None</option>${S.timers.map(x => `<option value="${esc(x.id)}" ${S.stage.timer === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
  </div></div>`;
}

function inspMessages() {
  const quick = ['Welcome! We’re glad you’re here', 'Please silence your phones', 'The service will begin shortly'];
  return `
  <div class="box"><div class="box-title">AUDIENCE MESSAGE</div><div class="panel">
    <div class="prow col"><input class="field" id="msgText" value="${esc(S.message.text)}" maxlength="240" placeholder="Type a message for the screen" autocomplete="off">
      <div class="ctl"><button class="btn sm ${S.message.on ? 'on' : ''}" data-do="msg">${S.message.on ? 'Hide' : 'Show'}</button><span class="sub">Shown over everything</span></div>
      <div class="chips" style="background:none;box-shadow:none;padding:0">${quick.map(q => `<button class="chip ghost" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>
  </div></div>
  <div class="box"><div class="box-title">STAGE MESSAGE</div><div class="panel">
    <div class="prow col"><input class="field" id="stageText" value="${esc(S.stage_message.text)}" maxlength="240" placeholder="Only the band sees this" autocomplete="off">
      <div class="ctl"><button class="btn sm ${S.stage_message.on ? 'on' : ''}" data-do="stagemsg">${S.stage_message.on ? 'Hide' : 'Show on stage'}</button></div></div>
  </div></div>
  <div class="box"><div class="box-title">TIMERS<button class="btn" data-do="addtimer">${ic('plus', 'sm')}Timer</button></div><div class="panel">
    ${S.timers.map(t => `<div class="timer" data-timer="${esc(t.id)}">
      <div><div class="name">${esc(t.name)}</div><div class="sub" style="color:var(--label-3);font-size:11.5px">${mmss(t.duration)} countdown</div></div>
      <div class="clock" data-clock="${esc(t.id)}">${mmss(t.left)}</div>
      <div class="acts">
        <button class="btn sm icon" data-tcmd="${t.running ? 'pause' : 'start'}" title="${t.running ? 'Pause' : 'Start'}">${ic(t.running ? 'pause' : 'play', 'sm')}</button>
        <button class="btn sm icon" data-tcmd="reset" title="Reset">${ic('reset', 'sm')}</button>
        <button class="btn sm icon plain" data-tedit title="Rename or change the time">${ic('edit', 'sm')}</button>
        <span style="flex:1"></span>
        <label class="chk"><input type="checkbox" data-tshow="audience" ${S.props.timer === t.id ? 'checked' : ''}>Screen</label>
        <label class="chk"><input type="checkbox" data-tshow="stage" ${S.stage.timer === t.id ? 'checked' : ''}>Stage</label>
        <button class="btn sm icon plain" data-tdel title="Delete">${ic('trash', 'sm')}</button></div></div>`).join('')
      || '<div class="prow"><span class="sub">No timers</span></div>'}
  </div></div>`;
}

function inspLights() {
  const g = S.lighting;
  if (!g) return '';
  const o = g.output;
  const lookBg = l => l.colors.length > 1 ? `linear-gradient(135deg, ${l.colors.join(', ')})` : l.colors[0];
  const looks = g.looks.map(l => l.name);
  return `
  <div class="box"><div class="box-title">STAGE<span class="pill ${o.protocol === 'off' ? '' : g.error ? 'warn' : 'ok'}">${o.protocol === 'off' ? 'Preview only' : g.error ? 'Error' : (o.protocol === 'artnet' ? 'Art-Net' : 'sACN') + ' live'}</span></div>
    <div class="rig" id="rig">${Array.from({ length: g.rig.count }, (_, i) => `<i class="fix" data-f="${i}"></i>`).join('')}</div></div>
  <div class="box"><div class="box-title">LOOKS</div><div class="looks">${g.looks.map(l =>
    `<button class="look ${sel(g.look === l.name)}" data-look="${esc(l.name)}" style="background:${l.name === 'Blackout' ? '#000' : lookBg(l)}">${esc(l.name)}</button>`).join('')}</div></div>
  <div class="box"><div class="box-title">LEVELS</div><div class="panel">
    <div class="prow"><div class="slider-row" style="width:100%"><span>Master</span><input type="range" min="0" max="100" value="${Math.round(g.master * 100)}" data-light="master" aria-label="Master brightness"><b>${Math.round(g.master * 100)}%</b></div></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Music</span><input type="range" min="0" max="100" value="${Math.round(g.reactive * 100)}" data-light="reactive" aria-label="How much the lights move with the music"><b>${Math.round(g.reactive * 100)}%</b></div></div>
  </div></div>
  <div class="box"><div class="box-title">FOLLOW THE SONG</div><div class="panel">
    <div class="prow"><span>Change look per section</span><input type="checkbox" class="switch" data-light-check="follow" ${g.follow ? 'checked' : ''} aria-label="Follow sections"></div>
    ${[['verse', 'Verse'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['other', 'Other']].map(([k, n]) => `<div class="prow"><span style="display:flex;align-items:center;gap:8px"><i style="width:9px;height:9px;border-radius:3px;background:${groupColor(n)}"></i>${n}</span>
      <select class="field" style="width:140px" data-light-map="${k}">${looks.map(l => `<option ${g.map[k] === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
  </div></div>
  <div class="box"><div class="box-title">DMX OUTPUT</div><div class="panel">
    <div class="prow"><span>Protocol</span>${segHtml('protocol', [['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN']], o.protocol, 'data-light-out')}</div>
    <div class="prow"><span>Address</span><input class="field" style="width:150px" id="lHost" value="${esc(o.host)}" spellcheck="false"></div>
    <div class="prow"><span>Universe</span><input class="field" style="width:80px" id="lUni" type="number" min="0" max="32767" value="${o.universe}"></div>
    ${g.error ? `<div class="prow"><span class="sub" style="color:var(--orange);white-space:normal">${esc(g.error)}</span></div>` : ''}
    <div class="prow"><span>Fixtures</span><input class="field" style="width:80px" id="lCount" type="number" min="1" max="64" value="${g.rig.count}"></div>
    <div class="prow"><span>Start address</span><input class="field" style="width:80px" id="lStart" type="number" min="1" max="512" value="${g.rig.start}"></div>
    <div class="prow"><span>Channels</span><select class="field" style="width:150px" id="lType">${[['rgb', 'RGB (3)'], ['drgb', 'Dimmer + RGB (4)'], ['rgbw', 'RGBW (4)']]
      .map(([v, n]) => `<option value="${v}" ${g.rig.type === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="prow"><span class="sub" style="white-space:normal">Test without lights: run QLC+ with an Art-Net input on this computer (address 127.0.0.1).</span></div>
  </div></div>`;
}

function inspPad() {
  const target = songPadTarget();
  const sub = pad.on
    ? (pad.follow && target ? `Following “${target.songTitle}”${target.shift ? ` (${target.shift > 0 ? '+' : ''}${target.shift} st)` : ''}` : 'Playing ambient drone')
    : (target ? `Song key: ${target.finalKey}` : 'Off · Pick a key or press Play');
  return `
  <div class="box"><div class="pad-hero">
    <div class="pad-head">
      <div><div class="pad-key-big ${pad.on ? 'on' : ''}">${esc(pad.key)}</div><div class="pad-sub">${esc(sub)}</div></div>
      <div style="display:flex;gap:6px">
        <button class="btn ${pad.auto ? 'on' : ''}" data-pad-auto style="${pad.auto ? 'background:var(--green);color:#04220f' : ''}" title="Figure out the key from the music and turn on the pad automatically">✦ Auto Pad</button>
        <button class="btn ${pad.on ? 'on' : 'primary'}" data-pad-toggle style="${pad.on ? 'background:var(--purple)' : ''}">${ic(pad.on ? 'pause' : 'play', 'sm')}${pad.on ? 'Stop' : 'Play'}</button>
      </div>
    </div>
  </div></div>
  <div class="box"><div class="box-title">KEYS<span class="sub" style="font-weight:400;text-transform:none;letter-spacing:0">${target ? `Song: ${esc(target.finalKey)}` : 'Tap to switch'}</span></div>
    <div class="pad-keys">${PAD_KEYS.map(k => `<button class="pad-key ${sel(pad.key === k)} ${target?.finalKey === k ? 'song-key' : ''}" data-pad-key="${esc(k)}">${esc(k)}</button>`).join('')}</div>
  </div>
  <div class="box"><div class="box-title">PAD SOUND</div><div class="panel">
    <div class="prow"><span>Follow song & AI key<div class="sub">Crossfades when the song or key changes</div></span><input type="checkbox" class="switch" data-pad-follow ${pad.follow ? 'checked' : ''} aria-label="Follow song key"></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Volume</span><input type="range" min="0" max="100" value="${Math.round(pad.vol * 100)}" data-pad-vol aria-label="Pad volume"><b>${Math.round(pad.vol * 100)}%</b></div></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Warmth</span><input type="range" min="0" max="100" value="${Math.round(pad.warmth * 100)}" data-pad-warmth aria-label="Pad warmth"><b>${Math.round(pad.warmth * 100)}%</b></div></div>
  </div></div>`;
}

function inspAI() {
  const s = song(view.id);
  const rec = S.audio.mode === 'record';
  return `
  <div class="box"><div class="ai-hero">
    <div class="state" id="aiState"><span class="dot"></span><span id="aiStateText">Idle</span></div>
    <div class="song" id="aiSong"></div>
    <div class="why" id="aiWhy">Press Listen and play music.</div>
    <div class="kv">
      <div><i>KEY</i><b id="aiKey">–</b></div>
      <div><i>SPEECH MODEL</i><b id="aiModel">–</b></div>
      <div><i>POSITION</i><b id="aiPos">–</b><span class="meterbar"><u id="aiPosBar"></u></span></div>
      <div><i>MATCH</i><b id="aiMatch">–</b><span class="meterbar"><u id="aiMatchBar"></u></span></div>
    </div>
    <div class="heard"><b>HEARD</b><span id="aiHeard">…</span></div>
    <button class="btn listen-btn ${S.audio.mode === 'listen' ? 'on' : ''}" data-do="listen" style="width:100%;margin-top:12px" ${rec ? 'disabled' : ''}>
      <span class="wave"><i></i><i></i><i></i><i></i></span>${S.audio.mode === 'listen' ? 'Stop Listening' : 'Start Listening'}</button>
  </div></div>
  <div class="box"><div class="box-title">DETECTORS</div><div class="panel">
    <div class="prow"><span>Music match<div class="sub">Songs you taught it (recorded once)</div></span><input type="checkbox" class="switch" data-ai="music" ${S.ai.music ? 'checked' : ''} aria-label="Music match"></div>
    <div class="prow"><span>Lyrics<div class="sub">Hears the words. No recording needed</div></span><input type="checkbox" class="switch" data-ai="lyrics" ${S.ai.lyrics ? 'checked' : ''} aria-label="Lyrics"></div>
    <div class="prow"><span>Speech model</span><select class="field" style="width:150px" data-ai-model>${[['tiny.en', 'Fast (tiny)'], ['base.en', 'Balanced (base)'], ['small.en', 'Accurate (small)'], ...(S.ai.custom || []).map(m => [m, `Trained: ${m}`])]
      .map(([v, n]) => `<option value="${v}" ${S.ai.model === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div></div>
  <div class="box"><div class="box-title">TEACH</div><div class="panel"><div class="prow col">
    <span style="white-space:normal;color:var(--label-2)">${!s ? 'Select a song first.' : rec ? `Recording <b style="color:var(--label)">${esc(song(S.audio.song)?.title)}</b>. Click each slide as it is sung, then stop.`
      : s.learned ? `<b style="color:var(--label)">${esc(s.title)}</b> is learned (${mmss(s.duration)}, ${s.cues.length} cues).` : `Play <b style="color:var(--label)">${esc(s.title)}</b> once and click each slide as it is sung. Then it is recognised from its music too.`}</span>
    <div class="ctl"><button class="btn sm" data-do="teach" ${!s || S.audio.mode === 'listen' ? 'disabled' : ''} style="${rec ? 'background:var(--red);color:#fff' : ''}">${ic('record', 'sm')}${rec ? 'Stop & Save' : 'Record'}</button>
      <span class="sub" id="recInfo"></span>${s?.learned && !rec ? `<button class="btn sm plain danger" data-do="forget">Forget</button>` : ''}</div></div></div></div>
  <div class="box"><div class="box-title">ACTIVITY</div><div class="panel"><ul class="log">${S.log.map(e => `<li class="${e.kind}"><time>${e.t}</time><span>${esc(e.text)}</span></li>`).join('') || '<li>Nothing yet</li>'}</ul></div></div>`;
}

function renderRig() {
  const rig = $('#rig');
  if (!rig) return;
  $$('.fix', rig).forEach((f, i) => {
    const c = RGB[i] || S?.lighting?.rgb?.[i] || [0, 0, 0];
    const col = `rgb(${c[0]},${c[1]},${c[2]})`;
    const lum = (c[0] + c[1] + c[2]) / 765;
    f.style.background = `radial-gradient(circle at 50% 45%, #fff ${lum * 12}%, ${col} ${20 + lum * 20}%, rgba(0,0,0,.6) 100%)`;
    f.style.boxShadow = `inset 0 0 0 1.5px #2b2b2e, 0 0 ${6 + lum * 22}px ${lum * 6}px ${col}`;
  });
}

// ---- dock: inputs and status ----------------------------------------------------------------
function renderDock() {
  const cur = S.input.source === 'file' ? `file:${S.input.path}` : `mic:${S.input.device}`;
  const busy = S.audio.mode !== 'idle';
  const chSel = d => d.channels < 2 || `mic:${d.id}` !== cur ? '' : `<select class="field chsel" data-channel title="Which input of this interface to listen to (e.g. the lead vocal from the desk)" ${busy ? 'disabled' : ''}>
      <option value="">Mix of all inputs</option>${Array.from({ length: d.channels }, (_, c) => `<option value="${c}" ${S.input.channel === c ? 'selected' : ''}>Input ${c + 1} only</option>`).join('')}</select>`;
  const tile = (key, kind, icon, name, removable, extra = '') => `
    <div class="tile ${key === cur ? 'sel' : ''} ${key === cur && busy ? 'busy' : ''}" data-key="${esc(key)}" tabindex="0" role="button" aria-label="${esc(kind)} ${esc(name)}">
      <div class="top">${ic(icon, 'sm')}${kind}<span class="state">${key === cur ? (busy ? (S.audio.mode === 'record' ? 'REC' : 'LISTENING') : 'ACTIVE') : ''}</span></div>
      <div class="name" title="${esc(name)}">${esc(name)}</div>${extra}
      <div class="vu"><i></i></div>
      ${removable ? `<button class="mini x btn plain icon" data-rm-input title="Remove">${ic('x', 'sm')}</button>` : ''}
    </div>`;
  if (document.activeElement?.matches?.('.chsel')) return;
  $('#inputs').innerHTML = S.devices.map(d => tile(`mic:${d.id}`, d.channels > 2 ? `${d.channels} INPUTS` : 'AUDIO IN', 'mic', d.name, false, chSel(d))).join('')
    + S.files.map(f => tile(`file:${f}`, 'AUDIO FILE', 'file', base(f), true)).join('')
    + `<button class="tile add" data-do="addinput">${ic('plus')}Audio file<span style="color:var(--label-3);font-size:11px">Demo without a band</span></button>`;
}

function renderLive() {
  if (!S) return;
  const on = LV.mode && LV.mode !== 'idle';
  const level = on ? Math.max(0, Math.min(100, (LV.level_db + 60) / 60 * 100)) : 0;
  $$('#inputs .tile[data-key]').forEach(t => {
    const mine = t.dataset.key === LV.input;
    t.querySelector('.vu i').style.width = (mine ? level : 0) + '%';
    t.classList.toggle('clip', mine && on && !!LV.clip);
  });

  const listening = S.audio.mode === 'listen', rec = S.audio.mode === 'record';
  const f = LV.mode === 'listen' && LV.status === 'following';
  const lsong = LV.lyric_song && song(LV.lyric_song);
  const btn = $('#listenBtn');
  btn.classList.toggle('on', listening); btn.classList.toggle('rec', rec);
  $('#listenLabel').textContent = rec ? `Recording ${mmss(LV.rec_t || 0)}` : listening ? 'Listening' : 'Listen';

  let state = 'idle', text = 'Idle', title = '', why = 'Press Listen and play music.';
  if (rec) { state = 'rec'; text = 'Recording'; title = song(S.audio.song)?.title || ''; why = `${mmss(LV.rec_t || 0)} recorded · ${LV.n_cues || 0} slide cues`; }
  else if (listening && LV.mode === 'listen') {
    if (f) { state = 'following'; text = 'Following the music'; title = LV.title; why = `Music match ${Math.round(LV.match * 100)}% · ${LV.shift ? `key ${LV.shift > 0 ? '+' : ''}${LV.shift}` : 'same key'}`; }
    else if (lsong) { state = 'following'; text = 'Following the lyrics'; title = lsong.title;
      why = `Slide ${(LV.lyric_slide ?? 0) + 1} by the words being sung${LV.confidence != null ? ` · ${Math.round(LV.confidence * 100)}% sure` : ''}`; }
    else { state = LV.status || 'waiting'; text = AI_STATUS[LV.status] || 'Listening'; why = LV.expect && song(LV.expect) ? `Expecting “${song(LV.expect).title}” next` : 'Play or sing a song from the playlist'; }
  } else if (listening) { state = 'waiting'; text = 'Starting…'; }
  const pill = $('#aiPill');
  pill.className = 'pill ' + (state === 'following' ? 'ok' : state === 'rec' ? 'warn' : listening ? 'ai' : '');
  $('#aiPillText').textContent = rec ? 'Recording' : listening ? (f || lsong ? `Following · ${title}` : text) : 'AI idle';

  const hero = $('#aiState');
  if (!hero) return;
  hero.className = 'state ' + state;
  $('#aiStateText').textContent = text;
  $('#aiSong').textContent = title;
  $('#aiWhy').textContent = why;
  $('#aiKey').textContent = f ? (LV.live_key ? `${LV.live_key} (${LV.shift >= 0 ? '+' : ''}${LV.shift} st)` : (LV.shift === 0 ? 'Same as recording' : `${LV.shift > 0 ? '+' : ''}${LV.shift} semitones`)) : (listening && LV.live_key ? LV.live_key : '–');
  $('#aiPos').textContent = f ? `${mmss(LV.pos)} / ${mmss(LV.dur)}` : (listening && LV.tempo ? `${LV.tempo} BPM` : '–');
  $('#aiPosBar').style.width = f && LV.dur ? 100 * LV.pos / LV.dur + '%' : '0';
  $('#aiMatch').textContent = f ? Math.round(LV.match * 100) + '%' : '–';
  $('#aiMatchBar').style.width = f ? Math.max(0, LV.match * 100) + '%' : '0';
  $('#aiMatchBar').style.background = f && LV.match < 0.6 ? 'var(--orange)' : 'var(--accent)';
  $('#aiModel').textContent = !S.ai.lyrics ? 'Off' : (({ loading: 'Loading…', ready: 'Ready', error: 'Failed', off: 'Off' })[LV.lyrics] || S.ai.model)
    + (LV.lyrics === 'ready' && LV.asr_ms ? ` · ${LV.asr_ms} ms` : '');
  $('#aiModel').style.color = LV.asr_ms > 1000 ? 'var(--orange)' : '';
  $('#aiHeard').textContent = LV.heard || (listening && S.ai.lyrics ? '…' : '—');
  const ri = $('#recInfo'); if (ri) ri.textContent = rec ? `${mmss(LV.rec_t || 0)} · ${LV.n_cues || 0} cues` : '';
  renderSongBar(); syncPadAuto();
}

function tick() {
  if (!S) return;
  const now = Date.now() / 1000 - ((S._skew ??= Date.now() / 1000 - S.now));
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $$('[data-clock]').forEach(el => {
    const t = S.timers.find(x => x.id === el.dataset.clock); if (!t) return;
    const left = t.running ? t.ends_at - now : t.left;
    el.textContent = mmss(left); el.classList.toggle('over', left < 0);
  });
}
setInterval(tick, 250);

// ---- toasts and sheets ----------------------------------------------------------------------
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

function ask({ title, message = '', value = '', placeholder = '', ok = 'OK', danger = false, input = true }) {
  return new Promise(resolve => {
    const d = $('#askDlg');
    $('#askTitle').textContent = title; $('#askMsg').textContent = message;
    $('#askBody').hidden = !input;
    $('#askInput').value = value; $('#askInput').placeholder = placeholder;
    $('#askOk').textContent = ok; $('#askOk').style.background = danger ? 'var(--red)' : '';
    d.returnValue = '';
    d.onclose = () => resolve(d.returnValue === 'ok' ? (input ? $('#askInput').value.trim() : true) : null);
    d.showModal();
    if (input) setTimeout(() => $('#askInput').select(), 30);
  });
}

async function pickFiles(kind) {
  if (pl) {
    if (kind === 'media') return pl.pickMedia();
    if (kind === 'audio') { const p = await pl.pickAudio(); return p ? [p] : []; }
    return pl.pickFiles({ title: 'Import songs', extensions: ['txt', 'xml'], multiple: true });
  }
  const p = await ask({ title: 'Full path of the file', message: 'In the desktop app this is a normal file picker.', placeholder: '/Users/…' });
  return p ? [p] : [];
}

// ---- song editor --------------------------------------------------------------------------------
function sectionNames(text) {
  return [...new Set(text.split('\n').map(l => l.trim().match(/^\[(.+)\]$/)).filter(Boolean).map(m => m[1].trim()))];
}
function renderArrangement() {
  const names = sectionNames($('#fText').value);
  $('#fSections').innerHTML = names.map(n => `<button type="button" class="chip ghost" data-add-sec="${esc(n)}" style="--c:${groupColor(n)}">${ic('plus')}${esc(n)}</button>`).join('')
    || '<span class="none">Add [Section] names in the lyrics to arrange them</span>';
  $('#fArrangement').innerHTML = arrangement.map((n, i) => `<button type="button" class="chip" data-rm-sec="${i}" style="--c:${groupColor(n)}" title="Remove">${esc(n)}${ic('x')}</button>`).join('')
    || '<span class="none">Default order</span>';
}
function openSongEditor(s) {
  editing = s ? s.id : null;
  $('#songDlgTitle').textContent = s ? 'Edit Song' : 'New Song';
  $('#fTitle').value = s?.title || ''; $('#fArtist').value = s?.artist || ''; $('#fCcli').value = s?.ccli || '';
  $('#fKey').value = s?.key || ''; $('#fBpm').value = s?.bpm || ''; $('#fText').value = s?.text || '';
  arrangement = [...(s?.arrangement || [])];
  renderArrangement();
  $('#songDlg').returnValue = '';
  $('#songDlg').showModal();
}
$('#fText').addEventListener('input', renderArrangement);
$('#fSections').onclick = e => { const b = e.target.closest('[data-add-sec]'); if (b) { arrangement.push(b.dataset.addSec); renderArrangement(); } };
$('#fArrangement').onclick = e => { const b = e.target.closest('[data-rm-sec]'); if (b) { arrangement.splice(Number(b.dataset.rmSec), 1); renderArrangement(); } };
$('#songDlg').addEventListener('close', () => {
  if ($('#songDlg').returnValue !== 'save' || !$('#fTitle').value.trim()) return;
  send({ type: 'song_save', id: editing, title: $('#fTitle').value, artist: $('#fArtist').value, text: $('#fText').value,
    arrangement, ccli: $('#fCcli').value, key: $('#fKey').value, bpm: $('#fBpm').value });
  if (!editing) pendingSelectTitle = $('#fTitle').value.trim();
});
let pendingSelectTitle = null;

// ---- screens -----------------------------------------------------------------------------------------
async function screensHtml() {
  const displays = pl ? await pl.displays().catch(() => []) : [];
  const open = pl ? await pl.outputs().catch(() => []) : [];
  const row = (kind, label, desc) => {
    const saved = store.get('display.' + kind, null);
    return `<div class="outrow"><span class="t">${ic(kind === 'audience' ? 'display' : 'music')}${label}<span class="sub" style="color:var(--label-3);font-weight:400">${desc}</span></span>
      <button class="btn sm ${open.includes(kind) ? 'on' : ''}" data-out="${kind}">${open.includes(kind) ? 'Close' : 'Open'}</button>
      ${pl ? `<select class="field" data-out-display="${kind}"><option value="">Automatic</option>${displays.map(d =>
        `<option value="${d.index}" ${saved === d.index ? 'selected' : ''}>${esc(d.name)} · ${d.width}×${d.height}${d.primary ? ' (this screen, window)' : ' (fullscreen)'}</option>`).join('')}</select>` : ''}</div>`;
  };
  return row('audience', 'Audience', 'lyrics, media, messages') + row('stage', 'Stage', 'for the band')
    + `<p style="color:var(--label-3);font-size:11.5px;margin:4px 2px 0">${pl ? `${displays.length} display${displays.length === 1 ? '' : 's'} connected. On a second screen the output opens fullscreen.` : 'Outputs open as browser windows.'}</p>`;
}
async function toggleOutput(kind) {
  if (!pl) { window.open('/' + kind, kind, 'width=960,height=540'); return; }
  const open = await pl.outputs();
  if (open.includes(kind)) await pl.closeOutput(kind);
  else { const d = store.get('display.' + kind, null); await pl.openOutput(kind, d === null ? undefined : d); }
}
async function showScreensPopover() {
  const pop = $('#popover');
  if (!pop.hidden) { pop.hidden = true; return; }
  const r = $('#screensBtn').getBoundingClientRect();
  pop.style.top = r.bottom + 8 + 'px'; pop.style.left = Math.min(window.innerWidth - 345, r.left - 120) + 'px';
  pop.innerHTML = `<h4>Screens</h4>${await screensHtml()}`;
  pop.hidden = false;
}
async function refreshScreens(container) { container.innerHTML = (container.id === 'popover' ? '<h4>Screens</h4>' : '<h3>Screens</h3>') + await screensHtml(); }

// ---- settings ----------------------------------------------------------------------------------------
let setPane = 'screens';
async function renderSettings() {
  $$('#setNav .row').forEach(r => r.classList.toggle('sel', r.dataset.v === setPane));
  const p = $('#setPane');
  if (setPane === 'screens') return refreshScreens(p);
  if (setPane === 'ai') p.innerHTML = `<h3>AI</h3>
    <div class="panel">
      <div class="prow"><span>Music match</span><input type="checkbox" class="switch" data-ai="music" ${S.ai.music ? 'checked' : ''}></div>
      <div class="prow"><span>Lyrics (speech model)</span><input type="checkbox" class="switch" data-ai="lyrics" ${S.ai.lyrics ? 'checked' : ''}></div>
      <div class="prow"><span>Model</span><select class="field" style="width:170px" data-ai-model>${[['tiny.en', 'Fast (tiny, 75 MB)'], ['base.en', 'Balanced (base, 140 MB)'], ['small.en', 'Accurate (small, 460 MB)'], ...(S.ai.custom || []).map(m => [m, `Trained: ${m}`])]
        .map(([v, n]) => `<option value="${v}" ${S.ai.model === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="prow"><span>Audio devices</span><button class="btn sm" data-do="devices">Refresh</button></div></div>
    <p>The speech model downloads once, the first time you listen with Lyrics on, then runs on this Mac with no internet.</p>
    <p>Every listening session is saved to <code>${esc(S.library_path || '')}/sessions</code>: what the AI decided and what you corrected. That is training data for a better model later.</p>`;
  if (setPane === 'remote') p.innerHTML = `<h3>Remote control</h3>
    <div class="panel"><div class="prow"><span>OSC over the network<div class="sub">Companion, Stream Deck, TouchOSC, QLab</div></span><input type="checkbox" class="switch" data-osc ${S.osc.enabled ? 'checked' : ''}></div>
      <div class="prow"><span>UDP port</span><input class="field" style="width:90px" type="number" id="oscPort" value="${S.osc.port}" min="1024" max="65535"></div></div>
    <p>OSC addresses: <code>/pl/next</code> <code>/pl/prev</code> <code>/pl/take</code> <code>/pl/black</code> <code>/pl/clear/all</code> <code>/pl/clear/slide</code> <code>/pl/mode/auto</code> <code>/pl/slide 3</code> <code>/pl/look/Warm</code> <code>/pl/listen/start</code> <code>/pl/timer/&lt;id&gt;/start</code></p>
    <p>HTTP on this Mac (Stream Deck “Website” action): <code>${location.origin}/api/next</code>, <code>/api/prev</code>, <code>/api/take</code>, <code>/api/clear/all</code>, <code>/api/look/Warm</code>, <code>/api/status</code>.</p>`;
  if (setPane === 'keys') p.innerHTML = `<h3>Keyboard shortcuts</h3><div class="kbd">${[
    ['→  or  Space', 'Next slide'], ['←', 'Previous slide'], ['Return', 'Take (Preview to Program)'], ['1 – 9', 'Slide 1–9 of the open song'],
    ['Esc', 'Clear the lyrics'], ['⇧ Esc', 'Clear everything'], ['B', 'Fade to black'], ['L', 'Logo'], ['M', 'Stop media'], ['P', 'Toggle drone pad'], ['⇧ P', 'Toggle Auto Pad'],
    ['⌘ L', 'Listen / stop'], ['⌘ N', 'New song'], ['⌘ F', 'Search'], ['⌘ K', 'Command palette'], ['⌘ 1 – 5', 'Inspector tabs'], ['⌘ \\', 'Sidebar'], ['⌘ ,', 'Settings']]
    .map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>`;
  if (setPane === 'about') p.innerHTML = `<div style="text-align:center;padding:20px 0"><img src="/ui/logo.png" alt="Project Live" style="max-width:300px;width:80%">
    <p style="margin-top:14px">Version ${esc(S.version)}</p><p>Presentation software that follows the band: it hears the song, follows the words and the music, runs the slides and the lights.</p>
    <p style="font-size:11.5px">Library: <code>${esc(S.library_path || '')}</code></p></div>`;
}
function openSettings(pane) { setPane = pane || setPane; renderSettings(); $('#settingsDlg').showModal(); }

// ---- commands ---------------------------------------------------------------------------------------------
function slideClick(i, forceLive = false) {
  send({ type: forceLive || clickTarget === 'live' ? 'go' : 'preview', song: view.id, slide: i });
}
function selectSong(id) { view = { kind: 'song', id }; store.set('view', view); renderSidebar(); renderDoc(); renderSongBar(); if (tab === 'ai') renderInspector(); }
function toggleListen() { send(S.audio.mode === 'listen' ? { type: 'audio_stop' } : { type: 'listen_start' }); }
function toggleTeach() {
  if (S.audio.mode === 'record') return send({ type: 'audio_stop' });
  if (view.kind === 'song' && view.id) send({ type: 'record_start', song: view.id });
}
function addToPlaylist(item, at) {
  const p = activePl(); if (!p) return;
  const items = [...p.items];
  items.splice(at ?? items.length, 0, item);
  send({ type: 'playlist_items', id: p.id, items });
}

async function doAction(what, el) {
  const s = song(view.id);
  switch (what) {
    case 'new': return openSongEditor(null);
    case 'import': { const paths = await pickFiles('songs'); if (paths.length) send({ type: 'song_import', paths }); return; }
    case 'edit': return s && openSongEditor(s);
    case 'delete': if (s && await ask({ title: `Delete “${s.title}”?`, message: 'The song, its recording and its cues are removed.', ok: 'Delete', danger: true, input: false })) send({ type: 'song_delete', id: s.id }); return;
    case 'forget': if (s && await ask({ title: 'Forget the recording?', message: `The app will no longer recognise “${s.title}” from its music.`, ok: 'Forget', danger: true, input: false })) send({ type: 'forget', song: s.id }); return;
    case 'teach': return toggleTeach();
    case 'addpl': return s && addToPlaylist({ type: 'song', id: s.id });
    case 'addmedia': { const paths = await pickFiles('media'); if (paths.length) send({ type: 'media_add', paths }); return; }
    case 'mediaview': view = { kind: 'media' }; store.set('view', view); renderSidebar(); return renderDoc();
    case 'listen': return toggleListen();
    case 'openstage': return toggleOutput('stage');
    case 'msg': send({ type: 'message', text: $('#msgText').value, on: !S.message.on }); return;
    case 'stagemsg': send({ type: 'message', stage: true, text: $('#stageText').value, on: !S.stage_message.on }); return;
    case 'addtimer': { const name = await ask({ title: 'New timer', message: 'Name and length, e.g. “Walk-in 5:00”.', value: 'Countdown 5:00' }); if (!name) return;
      const m = name.match(/^(.*?)\s*([\d:]+)$/); send({ type: 'timer_add', name: (m ? m[1] : name) || 'Countdown', seconds: m ? parseDuration(m[2]) ?? 300 : 300 }); return; }
    case 'addinput': { const p = await pickFiles('audio'); if (p[0]) send({ type: 'input_add', path: p[0] }); return; }
    case 'devices': send({ type: 'devices_refresh' }); return;
  }
}

// ---- events ----------------------------------------------------------------------------------------------------
document.addEventListener('click', async e => {
  const t = e.target;
  const pop = $('#popover');
  if (!pop.hidden && !pop.contains(t) && !t.closest('#screensBtn')) pop.hidden = true;
  const d = t.closest('[data-do]'); if (d) return doAction(d.dataset.do, d);
  const th = t.closest('[data-theme]'); if (th) return send({ type: 'theme', key: th.dataset.theme, value: th.dataset.v });
  const cl = t.closest('[data-clear]'); if (cl) return send({ type: 'clear', layer: cl.dataset.clear });
  const lk = t.closest('[data-look]'); if (lk) return send({ type: 'light_look', name: lk.dataset.look });
  const lo = t.closest('[data-light-out]'); if (lo) return send({ type: 'light_set', key: 'output', value: { ...S.lighting.output, protocol: lo.dataset.v } });
  const pk = t.closest('[data-pad-key]'); if (pk) return setPadKey(pk.dataset.padKey);
  if (t.closest('[data-pad-auto]')) return toggleAutoPad();
  if (t.closest('[data-pad-toggle]')) { if (pad.on) pad.auto = false; return togglePad(); }
  const q = t.closest('[data-quick]'); if (q) return send({ type: 'message', text: q.dataset.quick, on: true });
  const tc = t.closest('[data-tcmd]'); if (tc) return send({ type: 'timer', id: tc.closest('[data-timer]').dataset.timer, cmd: tc.dataset.tcmd });
  const td = t.closest('[data-tdel]'); if (td) return send({ type: 'timer_delete', id: td.closest('[data-timer]').dataset.timer });
  const te = t.closest('[data-tedit]');
  if (te) {
    const tm = S.timers.find(x => x.id === te.closest('[data-timer]').dataset.timer);
    const v = await ask({ title: 'Edit timer', message: 'Name and length, e.g. “Sermon 30:00”.', value: `${tm.name} ${mmss(tm.duration)}` });
    if (v) { const m = v.match(/^(.*?)\s*([\d:]+)$/); send({ type: 'timer_set', id: tm.id, name: m ? m[1] : v, seconds: m ? parseDuration(m[2]) : undefined }); }
    return;
  }
  const bgm = t.closest('[data-bg]'); if (bgm) return send({ type: 'theme', key: 'bg', value: S.theme.bg === 'media:' + bgm.dataset.bg ? 'aurora' : 'media:' + bgm.dataset.bg });
  const rmm = t.closest('[data-rm-media]'); if (rmm) return send({ type: 'media_remove', id: rmm.dataset.rmMedia });
  const out = t.closest('[data-out]');
  if (out) { await toggleOutput(out.dataset.out); const c = out.closest('#popover') || $('#setPane'); setTimeout(() => refreshScreens(c), 400); return; }
  const card = t.closest('.card[data-i]'); if (card) return slideClick(Number(card.dataset.i));
  const th2 = t.closest('.thumb[data-media]'); if (th2) return send({ type: 'media_play', id: th2.dataset.media });
});
document.addEventListener('dblclick', e => { const card = e.target.closest('.card[data-i]'); if (card) slideClick(Number(card.dataset.i), true); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.themeSelect) send({ type: 'theme', key: t.dataset.themeSelect, value: t.value });
  else if (t.dataset.themeCheck) send({ type: 'theme', key: t.dataset.themeCheck, value: t.checked });
  else if (t.dataset.stage) send({ type: 'stage', key: t.dataset.stage, value: t.checked });
  else if (t.matches('[data-stage-timer]')) send({ type: 'stage', key: 'timer', value: t.value || null });
  else if (t.dataset.ai) send({ type: 'ai', key: t.dataset.ai, value: t.checked });
  else if (t.matches('[data-ai-model]')) send({ type: 'ai', key: 'model', value: t.value });
  else if (t.dataset.lightCheck) send({ type: 'light_set', key: t.dataset.lightCheck, value: t.checked });
  else if (t.dataset.lightMap) send({ type: 'light_set', key: 'map', value: { kind: t.dataset.lightMap, look: t.value } });
  else if (t.dataset.light) send({ type: 'light_set', key: t.dataset.light, value: t.value / 100 });
  else if (t.matches('#lHost, #lUni')) send({ type: 'light_set', key: 'output', value: { ...S.lighting.output, host: $('#lHost').value, universe: Number($('#lUni').value) } });
  else if (t.matches('#lCount, #lStart, #lType')) send({ type: 'light_set', key: 'rig', value: { count: Number($('#lCount').value), start: Number($('#lStart').value), type: $('#lType').value } });
  else if (t.dataset.tshow === 'audience') send({ type: 'prop', key: 'timer', value: t.checked ? t.closest('[data-timer]').dataset.timer : null });
  else if (t.dataset.tshow === 'stage') send({ type: 'stage', key: 'timer', value: t.checked ? t.closest('[data-timer]').dataset.timer : null });
  else if (t.matches('#msgText')) send({ type: 'message', text: t.value });
  else if (t.matches('#stageText')) send({ type: 'message', stage: true, text: t.value });
  else if (t.matches('[data-osc]')) send({ type: 'osc', enabled: t.checked });
  else if (t.matches('#oscPort')) send({ type: 'osc', port: Number(t.value) });
  else if (t.matches('[data-channel]')) send({ type: 'input_select', source: 'mic', device: S.input.device, channel: t.value === '' ? null : Number(t.value) });
  else if (t.matches('[data-pad-follow]')) { pad.follow = t.checked; store.set('pad.follow', pad.follow); if (pad.follow) { pad.lastAuto = null; syncPadAuto(); } renderInspector(); }
  else if (t.dataset.outDisplay) store.set('display.' + t.dataset.outDisplay, t.value === '' ? null : Number(t.value));
  else return;
  if (t.closest('#insp')) t.blur();
});
document.addEventListener('input', e => {
  if (e.target.type === 'range') {
    const r = e.target; r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%');
    const b = r.parentElement.querySelector('b'); if (b) b.textContent = r.value + '%';
    if (r.matches('[data-pad-vol]')) {
      pad.vol = r.value / 100; store.set('pad.vol', pad.vol);
      if (pad.master && pad.ctx) pad.master.gain.setTargetAtTime(pad.vol * 0.45, pad.ctx.currentTime, 0.05);
    } else if (r.matches('[data-pad-warmth]')) {
      pad.warmth = r.value / 100; store.set('pad.warmth', pad.warmth);
      if (pad.filter && pad.ctx) pad.filter.frequency.setTargetAtTime(padCutoff(), pad.ctx.currentTime, 0.05);
    }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('#msgText')) { send({ type: 'message', text: e.target.value, on: true }); e.target.blur(); }
  if (e.key === 'Enter' && e.target.matches('#stageText')) { send({ type: 'message', stage: true, text: e.target.value, on: true }); e.target.blur(); }
});

$('#mode').onclick = e => { const b = e.target.closest('[data-v]'); if (b) send({ type: 'mode', value: b.dataset.v }); };
$('#padPill').onclick = () => togglePad();
$('#songBar').onclick = e => { const b = e.target.closest('.sb-seg'); if (b) send({ type: clickTarget === 'preview' ? 'preview' : 'go', song: b.dataset.song, slide: Number(b.dataset.i) }); };
$('#clickTarget').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { clickTarget = b.dataset.v; store.set('click', clickTarget); renderToolbar(); } };
$('#tabs').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { tab = b.dataset.v; store.set('tab', tab); $('#insp').scrollTop = 0; renderInspector(); } };
$('#take').onclick = () => send({ type: 'take' });
$('#prev').onclick = () => send({ type: 'step', delta: -1 });
$('#next').onclick = () => send({ type: 'step', delta: 1 });
$('#lyLogo').onclick = () => send({ type: 'prop', key: 'logo', value: !S.props.logo });
$('#lyBlack').onclick = () => send({ type: 'black' });
$('#listenBtn').onclick = toggleListen;
$('#screensBtn').onclick = showScreensPopover;
$('#settingsBtn').onclick = () => openSettings();
$('#setNav').onclick = e => { const r = e.target.closest('[data-v]'); if (r) { setPane = r.dataset.v; renderSettings(); } };
$('#setDone').onclick = () => $('#settingsDlg').close();
$('#toggleSidebar').onclick = () => { document.body.classList.toggle('no-sidebar'); store.set('sidebar', !document.body.classList.contains('no-sidebar')); };
if (store.get('sidebar', true) === false) document.body.classList.add('no-sidebar');
$('#search').oninput = e => { query = e.target.value; renderSidebar(); };
$('#newSong').onclick = () => openSongEditor(null);
$('#importSongs').onclick = () => doAction('import');
$('#addMedia').onclick = () => doAction('addmedia');
$('#mediaOpen').onclick = () => doAction('mediaview');
$('#plSelect').onchange = e => send({ type: 'playlist_activate', id: e.target.value });
$('#plNew').onclick = async () => { const n = await ask({ title: 'New playlist', value: 'Sunday Service', ok: 'Create' }); if (n) send({ type: 'playlist_new', name: n }); };
$('#plHeader').onclick = async () => { const n = await ask({ title: 'Section header', message: 'A divider in the playlist, e.g. “Worship”, “Sermon”.', value: 'Worship', ok: 'Add' }); if (n) addToPlaylist({ type: 'header', text: n }); };
$('#plMore').onclick = async () => {
  const p = activePl(); if (!p) return;
  const n = await ask({ title: 'Rename playlist', message: 'Clear the name to delete the playlist.', value: p.name, ok: 'Save' });
  if (n === null) return;
  if (n === '') { if (await ask({ title: `Delete “${p.name}”?`, ok: 'Delete', danger: true, input: false })) send({ type: 'playlist_delete', id: p.id }); }
  else send({ type: 'playlist_rename', id: p.id, name: n });
};
const zoom = store.get('zoom', 186);
$('#zoom').value = zoom; document.documentElement.style.setProperty('--card', zoom + 'px');
$('#zoom').addEventListener('input', e => { document.documentElement.style.setProperty('--card', e.target.value + 'px'); store.set('zoom', Number(e.target.value)); });

// sidebar lists: click, add, remove
$('#library').onclick = e => {
  const li = e.target.closest('[data-song]'); if (!li) return;
  if (e.target.closest('[data-act=add]')) return addToPlaylist({ type: 'song', id: li.dataset.song });
  selectSong(li.dataset.song);
};
$('#playlist').onclick = e => {
  const li = e.target.closest('[data-idx]'); if (!li) return;
  if (e.target.closest('[data-act=rm]')) {
    const p = activePl(); const items = [...p.items]; items.splice(Number(li.dataset.idx), 1);
    return send({ type: 'playlist_items', id: p.id, items });
  }
  if (li.dataset.song) selectSong(li.dataset.song);
  else if (li.dataset.media) send({ type: 'media_play', id: li.dataset.media });
};
$('#inputs').onclick = e => {
  const t = e.target.closest('.tile[data-key]'); if (!t || e.target.closest('.chsel')) return;
  const key = t.dataset.key, file = key.startsWith('file:');
  if (e.target.closest('[data-rm-input]')) return send({ type: 'input_remove', path: key.slice(5) });
  send(file ? { type: 'input_select', source: 'file', path: key.slice(5) } : { type: 'input_select', source: 'mic', device: Number(key.slice(4)) });
};
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-i], .tile[data-key], .row[data-song], .row[data-media], .thumb[data-media]')) {
    e.preventDefault(); e.stopPropagation(); e.target.click();
  }
}, true);

// drag and drop: library/media -> playlist, and reordering the playlist
document.addEventListener('dragstart', e => {
  const t = e.target.closest?.('[draggable=true]'); if (!t) return;
  let data;
  if (t.closest('#playlist')) data = { move: Number(t.dataset.idx) };
  else if (t.dataset.song) data = { item: { type: 'song', id: t.dataset.song } };
  else if (t.dataset.media) data = { item: { type: 'media', id: t.dataset.media } };
  if (!data) return;
  e.dataTransfer.setData('application/x-pl', JSON.stringify(data));
  e.dataTransfer.effectAllowed = 'copyMove';
});
const plEl = $('#playlist');
function dropIndex(e) {
  const rows = $$('[data-idx]', plEl);
  for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY < b.top + b.height / 2) return { idx: Number(r.dataset.idx), row: r, above: true }; }
  const last = rows[rows.length - 1];
  return { idx: rows.length ? Number(last.dataset.idx) + 1 : 0, row: last, above: false };
}
plEl.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('application/x-pl')) return;
  e.preventDefault();
  $$('.drop-above, .drop-below', plEl).forEach(r => r.classList.remove('drop-above', 'drop-below'));
  const d = dropIndex(e);
  if (d.row) d.row.classList.add(d.above ? 'drop-above' : 'drop-below'); else plEl.classList.add('drop-target');
});
plEl.addEventListener('dragleave', e => { if (!plEl.contains(e.relatedTarget)) { plEl.classList.remove('drop-target'); $$('.drop-above, .drop-below', plEl).forEach(r => r.classList.remove('drop-above', 'drop-below')); } });
plEl.addEventListener('drop', e => {
  e.preventDefault();
  plEl.classList.remove('drop-target');
  let data; try { data = JSON.parse(e.dataTransfer.getData('application/x-pl')); } catch (err) { return; }
  let { idx } = dropIndex(e);
  const p = activePl(); const items = [...p.items];
  if (data.move !== undefined) {
    const [it] = items.splice(data.move, 1);
    if (data.move < idx) idx -= 1;
    items.splice(idx, 0, it);
  } else items.splice(idx, 0, data.item);
  send({ type: 'playlist_items', id: p.id, items });
});

// keyboard shortcuts
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  const k = e.key, cmd = e.metaKey || e.ctrlKey;
  if (cmd) {
    const map = { k: openPalette, l: toggleListen, n: () => openSongEditor(null), f: () => $('#search').focus(), ',': () => openSettings(), '\\': () => $('#toggleSidebar').click() };
    if (map[k.toLowerCase()]) { e.preventDefault(); return map[k.toLowerCase()](); }
    if (/^[1-5]$/.test(k)) { e.preventDefault(); tab = ['show', 'messages', 'lights', 'pad', 'ai'][Number(k) - 1]; store.set('tab', tab); return renderInspector(); }
    return;
  }
  if (typing || e.altKey) return;
  if (k === 'ArrowRight' || k === ' ') { e.preventDefault(); send({ type: 'step', delta: 1 }); }
  else if (k === 'ArrowLeft') { e.preventDefault(); send({ type: 'step', delta: -1 }); }
  else if (k === 'Enter') { e.preventDefault(); send({ type: 'take' }); }
  else if (k === 'Escape') send({ type: 'clear', layer: e.shiftKey ? 'all' : 'slide' });
  else if (k === 'b' || k === 'B') send({ type: 'black' });
  else if (k === 'l' || k === 'L') send({ type: 'prop', key: 'logo', value: !S.props.logo });
  else if (k === 'm' || k === 'M') send({ type: 'clear', layer: 'media' });
  else if (k === 'p' || k === 'P') { if (e.shiftKey) toggleAutoPad(); else togglePad(); }
  else if (/^[1-9]$/.test(k) && view.kind === 'song' && song(view.id) && Number(k) <= song(view.id).n_slides) slideClick(Number(k) - 1);
});

// a newly saved song opens once it arrives
setInterval(() => {
  if (pendingSelectTitle && L.songs.length) {
    const s = L.songs.find(x => x.title === pendingSelectTitle);
    if (s) { pendingSelectTitle = null; selectSong(s.id); }
  }
}, 200);

// ---- command palette (⌘K) ------------------------------------------------------------
const setTab = t => { tab = t; store.set('tab', t); renderInspector(); };
function paletteItems() {
  const acts = [
    ['Take Preview to Program', '↵', () => send({ type: 'take' })],
    ['Next slide', '→', () => send({ type: 'step', delta: 1 })],
    ['Previous slide', '←', () => send({ type: 'step', delta: -1 })],
    [S?.audio.mode === 'listen' ? 'Stop listening' : 'Start listening', '⌘L', toggleListen],
    ['Slides: Manual', '', () => send({ type: 'mode', value: 'manual' })],
    ['Slides: Assist', '', () => send({ type: 'mode', value: 'assist' })],
    ['Slides: Auto', '', () => send({ type: 'mode', value: 'auto' })],
    ['Clear all layers', '⇧Esc', () => send({ type: 'clear', layer: 'all' })],
    ['Fade to black', 'B', () => send({ type: 'black' })],
    ['Toggle logo', 'L', () => send({ type: 'prop', key: 'logo', value: !S.props.logo })],
    ['Toggle drone pad', 'P', togglePad],
    ['Toggle Auto Pad', '⇧P', toggleAutoPad],
    ['New song', '⌘N', () => openSongEditor(null)],
    ['Import songs…', '', () => doAction('import')],
    ['Add media…', '', () => doAction('addmedia')],
    ['Show all media', '', () => doAction('mediaview')],
    ['Screens…', '', showScreensPopover],
    ['Settings', '⌘,', () => openSettings()],
    ...['Show', 'Messages', 'Lights', 'Pad', 'AI'].map((t, i) => [`Inspector: ${t}`, `⌘${i + 1}`, () => setTab(t.toLowerCase())]),
  ].map(([label, key, run]) => ({ group: 'Actions', label, key, run }));
  const songs = L.songs.map(s => ({ group: 'Songs', label: s.title, key: s.key || '', sub: s.artist || '', run: () => selectSong(s.id) }));
  const pls = L.playlists.lists.map(p => ({ group: 'Playlists', label: p.name, key: '', run: () => send({ type: 'playlist_activate', id: p.id }) }));
  const pads = PAD_KEYS.map(k => ({ group: 'Drone Pad', label: `Pad key: ${k}`, key: pad.key === k ? 'Active' : '', run: () => { if (!pad.on) togglePad(); setPadKey(k); } }));
  return [...acts, ...songs, ...pls, ...pads];
}
let palSel = 0, palList = [];
function renderPalette() {
  const q = $('#palInput').value.trim().toLowerCase();
  palList = paletteItems().filter(it => !q || (it.label + ' ' + (it.sub || '')).toLowerCase().includes(q)).slice(0, 60);
  palSel = Math.min(palSel, Math.max(0, palList.length - 1));
  let g = '';
  $('#palList').innerHTML = palList.length ? palList.map((it, i) => (it.group !== g ? `<li class="pal-group">${esc(g = it.group)}</li>` : '')
    + `<li class="pal-item ${i === palSel ? 'sel' : ''}" data-i="${i}" role="option" aria-selected="${i === palSel}"><span class="t">${esc(it.label)}</span>`
    + (it.sub ? `<span class="sub">${esc(it.sub)}</span>` : '') + (it.key ? `<kbd>${esc(it.key)}</kbd>` : '') + '</li>').join('')
    : '<li class="pal-empty">No results</li>';
  $('#palList .sel')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() { $('#palInput').value = ''; palSel = 0; renderPalette(); $('#palDlg').showModal(); $('#palInput').focus(); }
function runPalette(i) { const it = palList[i]; $('#palDlg').close(); if (it) it.run(); }
$('#palInput').oninput = () => { palSel = 0; renderPalette(); };
$('#palInput').onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % Math.max(1, palList.length); renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(palSel); }
};
$('#palList').onclick = e => { const li = e.target.closest('.pal-item'); if (li) runPalette(Number(li.dataset.i)); };
$('#palDlg').onclick = e => { if (e.target === $('#palDlg')) $('#palDlg').close(); };
$('#palBtn').onclick = openPalette;
