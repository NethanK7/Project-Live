// Lights › Show › the timeline: a song's lighting on lanes, generated from the music and a vibe in plain words,
// with the song's stems (kick, snare, hats, bass, guitar, vocals) under the waveform: mute what the lights should ignore.
//   1. pick a song (its Teach recording, or choose its audio file)   2. Analyse: beats, sections, energy
//   3. describe the vibe, Generate                                    4. edit clips: drag, stretch, recolour
//   5. play: with the transport (the song plays here too), or let it follow the band
import { app, pickFiles } from '/framework/core.js';
import { $, esc, ic, mmss, panel, prop, select, slider, toggle } from '/framework/kit.js';
import { G, send, throttle, ui } from './common.js';

export const tl = { song: null, sel: null, zoom: 12, snap: true, vibe: null };   // zoom: pixels per second
export const STEMS = { kick: ['Kick', '#ff375f'], snare: ['Snare', '#ffd60a'], hats: ['Hats', '#64d2ff'], bass: ['Bass', '#bf5af2'], guitar: ['Guitar · keys', '#ff9f0a'], vocals: ['Vocals', '#30d158'] };
const KIND = { intro: ['Intro', '#3a4a7a'], verse: ['Verse', '#1e56ff'], build: ['Build', '#ff9f0a'], drop: ['Drop', '#ff375f'], breakdown: ['Breakdown', '#7a2cff'], outro: ['Outro', '#3a4a7a'] };
const VIBE = 'Warm and moody — build slowly, then hit hard on the drop';
const audio = () => $('#tlAudio');

export function openTimeline() { const g = G(); return g.timeline && g.timeline.song === tl.song ? g.timeline : null; }
export const songsList = () => {
  const order = (app.playlist()?.items || []).filter(i => i.type === 'song').map(i => i.id);
  return [...order.map(id => app.song(id)).filter(Boolean), ...app.L.songs.filter(s => !order.includes(s.id))];
};

export function left(g) {
  const lit = Object.values(g.status).filter(s => s === '').length, routes = Object.values(g.outputs).filter(o => o.protocol !== 'off').length;
  return `<aside class="side left"><div class="scroll">
    ${panel('Rig', `<div class="rig-status"><b>${g.fixtures.length}</b><span>fixtures</span>
      <span class="pill ${routes && lit === routes ? 'ok' : routes ? 'warn' : ''}">${routes ? (lit === routes ? 'Connected' : 'Check outputs') : 'Preview only'}</span></div>
      <div class="chips pad">${g.groups.map(x => `<span class="chip">${esc(x.name)} · ${x.fixtures.length}</span>`).join('')}</div>`)}
    ${panel('Songs', `<ul class="list tl-songs">${songsList().map(s => {
      const info = g.tl_songs[s.id], live = app.S.live.song === s.id;
      return `<li class="row ${tl.song === s.id ? 'sel' : ''} ${live ? 'live' : ''}" data-act="lights.tlSong" data-v="${esc(s.id)}" tabindex="0">${ic('music', 'sm')}<span class="t">${esc(s.title)}</span>
        ${info?.clips ? `<span class="pill ok">${info.clips}</span>` : info?.analysed ? '<span class="pill">Analysed</span>' : s.learned ? `<span class="muted" title="Has a recording">${ic('wave', 'sm')}</span>` : ''}</li>`;
    }).join('') || '<li class="hint">No songs</li>'}</ul>`)}
  </div></aside>`;
}

export function header(g, t, s) {
  const info = g.tl_songs[tl.song] || {}, busy = g.analysing.includes(tl.song);
  const p = t?.parsed;
  return `<div class="tl-head">
    <div class="tl-title"><h1>${esc(s?.title || 'Pick a song')}</h1>
      ${t?.analysis?.bpm ? `<span class="pill">${Math.round(t.analysis.bpm)} BPM</span><span class="pill">${mmss(t.analysis.duration)}</span>` : ''}
      <span class="grow"></span>
      ${s ? `<button type="button" class="btn sm" data-act="lights.tlAudio">${ic('file', 'sm')}${info.audio || s.learned ? 'Change audio' : 'Choose audio'}</button>
        <button type="button" class="btn sm ${t?.analysis?.sections ? '' : 'primary'}" data-act="lights.tlAnalyse" ${busy || !(info.audio || s.learned) ? 'disabled' : ''}>${busy ? 'Analysing…' : t?.analysis?.sections ? 'Re-analyse' : 'Analyse'}</button>` : ''}
    </div>
    ${t?.analysis?.sections ? `<div class="vibe">
      <textarea class="field" id="tlVibe" rows="2" placeholder="${esc(VIBE)}" data-enter="lights.tlGenerate">${esc(tl.vibe ?? t.vibe ?? '')}</textarea>
      <button type="button" class="btn primary" data-act="lights.tlGenerate">${ic('sparkle', 'sm')}Generate</button></div>
      ${p ? `<div class="understood"><span class="label-sm">Understood</span>${p.palette.map(c => `<i class="dot-c" style="background:${c}"></i>`).join('')}
        ${p.understood.map(w => `<span class="chip mini">${esc(w)}</span>`).join('') || '<span class="muted small">defaults</span>'}</div>` : ''}` : ''}
  </div>`;
}

function transport(g, t) {
  const play = g.tl_play, mine = play.song === tl.song;
  return `<div class="transport-bar">
    <button type="button" class="btn icon" data-act="lights.tlStart" title="To the start" aria-label="To the start">${ic('prev', 'sm')}</button>
    <button type="button" class="btn play ${mine && play.playing ? 'on' : ''}" data-act="lights.tlPlay" aria-label="Play or pause">${ic(mine && play.playing ? 'pause' : 'play', 'sm')}${mine && play.playing ? (play.by === 'band' ? 'With the band' : 'Pause') : 'Play'}</button>
    <span class="tc"><b data-keep="tc">0:00</b> / ${mmss(t.analysis.duration)}</span>
    <span class="grow"></span>
    <label class="chk">${toggle('lights.tlFollow', g.tl_follow, 'Follow the band')}Follow the band</label>
    <label class="chk"><input type="checkbox" data-change="lights.tlSnap" ${tl.snap ? 'checked' : ''}>Snap to beats</label>
    <label class="zoom">${ic('search', 'sm')}<input type="range" min="4" max="60" value="${tl.zoom}" data-input="lights.tlZoom" aria-label="Zoom"></label>
    <audio id="tlAudio" data-keep="${esc(tl.song)}" src="/song-audio/${encodeURIComponent(tl.song)}" preload="auto"></audio>
  </div>`;
}

function waveSvg(a, W) {
  const n = a.wave.length, h = 56;
  const pts = a.wave.map((v, i) => `${(i / n * W).toFixed(1)},${(h / 2 - v * h / 2).toFixed(1)}`).join(' ');
  const low = a.wave.map((v, i) => `${(i / n * W).toFixed(1)},${(h / 2 + v * h / 2).toFixed(1)}`).reverse().join(' ');
  const energy = a.energy.map((v, i) => `${(i * 0.25 / a.duration * W).toFixed(1)},${(h - v * h).toFixed(1)}`).join(' ');
  return `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none"><polygon points="${pts} ${low}" class="wf"/><polyline points="${energy}" class="en"/></svg>`;
}

function lanes(g, t) {
  const a = t.analysis, pps = tl.zoom, W = Math.max(400, Math.ceil(a.duration * pps));
  const x = s => (s * pps).toFixed(1);
  const bars = (a.downbeats || []).map((d, i) => `<i style="left:${x(d)}px" class="${i % 4 === 0 ? 'four' : ''}"></i>`).join('');
  const groupName = id => g.groups.find(gr => gr.id === id)?.name || 'All fixtures';
  return `<div class="tl-scroll" id="tlScroll"><div class="tl-canvas" style="width:${W + 140}px;--pps:${pps}">
    <div class="tl-row tl-ruler" data-act="lights.tlSeek"><div class="lane-name"></div><div class="lane-body" style="width:${W}px">
      ${Array.from({ length: Math.ceil(a.duration / 10) + 1 }, (_, i) => `<span style="left:${x(i * 10)}px">${mmss(i * 10)}</span>`).join('')}</div></div>
    <div class="tl-row tl-wave" data-act="lights.tlSeek"><div class="lane-name">Song</div><div class="lane-body" style="width:${W}px">
      ${a.sections.map(s => `<div class="sec" style="left:${x(s.start)}px;width:${x(s.end - s.start)}px;--k:${KIND[s.kind]?.[1] || '#555'}"><b>${esc(s.name || KIND[s.kind]?.[0] || s.kind)}</b></div>`).join('')}
      <div class="wf-wrap" data-keep="wf-${esc(t.song)}-${pps}-${a.wave.length}">${waveSvg(a, W)}</div></div></div>
    ${a.stems ? g.parts.map(p => stemRow(g, t, p, W)).join('') : ''}
    ${t.lanes.map(ln => `<div class="tl-row tl-lane ${tl.sel?.lane === ln.id && !tl.sel.clip ? 'sel' : ''}" data-key="ln-${esc(ln.id)}">
      <div class="lane-name" data-act="lights.tlLaneSel" data-v="${esc(ln.id)}"><b>${esc(ln.name)}</b><small>${esc(ln.role)} · ${esc(groupName(ln.group))}</small></div>
      <div class="lane-body" style="width:${W}px" data-lane="${esc(ln.id)}" data-dbl="lights.tlAddClip"><div class="bars">${bars}</div>
        ${ln.clips.map(c => {
          const bg = c.kind === 'hit' ? '#ffffff' : c.colors.length > 1 ? `linear-gradient(90deg, ${c.colors.join(', ')})` : c.colors[0];
          return `<div class="clip ${c.kind} ${tl.sel?.clip === c.id ? 'sel' : ''}" data-key="${esc(c.id)}" data-clip="${esc(c.id)}" data-lane="${esc(ln.id)}"
            style="left:${x(c.start)}px;width:${Math.max(4, (c.end - c.start) * pps).toFixed(1)}px;--fill:${bg};--lv:${c.level};--from:${c.from ?? c.level}" title="${esc(c.fx ? g.fx_types[c.fx] : c.kind === 'hit' ? 'Hit' : 'Look')} · ${mmss(c.start)}–${mmss(c.end)}">
            <i class="h l"></i>${c.kind === 'hit' ? '' : `<span>${esc(c.fx ? g.fx_types[c.fx].split(' ')[0] : '')}${c.from != null ? ' ↗' : ''}</span>`}<i class="h r"></i></div>`;
        }).join('')}</div></div>`).join('')}
    <div class="tl-row tl-add"><div class="lane-name"><button type="button" class="btn xs ghost" data-act="lights.tlLaneAdd">${ic('plus', 'sm')}Lane</button></div></div>
    <div class="playhead-tl" data-keep="ph-tl"></div>
  </div></div>`;
}

function stemRow(g, t, p, W) {
  const st = t.analysis.stems[p], rule = g.react[p], d = t.analysis.duration, h = 26;
  const n = st.level.length;
  const pts = st.level.map((v, i) => `${(i / Math.max(1, n - 1) * W).toFixed(1)},${(h - v * h).toFixed(1)}`).join(' ');
  const ticks = st.hits.map(x => `<line x1="${(x / d * W).toFixed(1)}" x2="${(x / d * W).toFixed(1)}" y1="2" y2="${h}"/>`).join('');
  return `<div class="tl-row tl-stem ${rule.on ? '' : 'muted'} ${ui.stem === p ? 'sel' : ''}" style="--sc:${STEMS[p][1]}" data-key="stem-${p}">
    <div class="lane-name stem-name" data-act="lights.stemSel" data-v="${p}"><b>${STEMS[p][0]}</b>
      <span class="stem-tools"><i class="smeter" data-keep="sm-${p}"><i></i></i>
        <button type="button" class="mute ${rule.on ? '' : 'off'}" data-act="lights.stemMute" data-v="${p}" title="${rule.on ? 'Mute: the lights ignore the' : 'Unmute the'} ${STEMS[p][0].toLowerCase()}">${rule.on ? 'On' : 'Off'}</button></span></div>
    <div class="lane-body" style="width:${W}px"><svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" data-keep="st-${esc(t.song)}-${tl.zoom}-${p}">
      <polyline points="0,${h} ${pts} ${W},${h}" class="lv"/><g class="ticks">${ticks}</g></svg></div></div>`;
}

export function inspector(g, t) {
  const sel = tl.sel, ln = sel && t?.lanes.find(x => x.id === sel.lane), c = ln && sel.clip && ln.clips.find(x => x.id === sel.clip);
  if (c) {
    const fx = [['', 'None (steady)'], ...Object.entries(g.fx_types)];
    return panel(c.kind === 'hit' ? 'Hit' : 'Clip', `
      ${prop('Start', `<input class="field num" type="number" step="0.1" value="${c.start}" data-change="lights.tlClipNum" data-k="start">`)}
      ${prop('End', `<input class="field num" type="number" step="0.1" value="${c.end}" data-change="lights.tlClipNum" data-k="end">`)}
      <div class="clip-cols pad">${c.colors.map((col, i) => `<label class="color-dot big"><input type="color" value="${col}" data-change="lights.tlClipCol" data-i="${i}"></label>`).join('')}
        ${c.colors.length < 6 ? `<button type="button" class="btn xs" data-act="lights.tlClipColAdd">${ic('plus', 'sm')}</button>` : ''}${c.colors.length > 1 ? `<button type="button" class="btn xs ghost" data-act="lights.tlClipColDel">−</button>` : ''}</div>
      <div class="prop">${slider('lights.tlClipLevel', Math.round(c.level * 100), { label: c.from != null ? 'To' : 'Level' })}</div>
      ${c.kind === 'look' ? `<div class="prop">${slider('lights.tlClipFrom', Math.round((c.from ?? c.level) * 100), { label: 'From' })}</div>
        ${prop('Ramp', toggle('lights.tlClipRamp', c.from != null, 'Ramp'), 'Fade from one level to the other')}
        ${prop('Effect', select('lights.tlClipFx', fx, c.fx || ''))}
        ${c.fx ? prop('Speed', `<div class="seg sm">${[[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4']].map(([v, l]) => `<button type="button" data-act="lights.tlClipRate" data-v="${v}" class="${c.rate === v ? 'sel' : ''}">${l}</button>`).join('')}</div>`, 'per beat') : ''}` : ''}
      <div class="row-acts panel-foot"><button type="button" class="btn sm ghost danger" data-act="lights.tlClipDel">Delete</button><span class="grow"></span><span class="muted small">${esc(ln.name)}</span></div>`);
  }
  if (ln) {
    return panel('Lane', `${prop('Name', `<input class="field" value="${esc(ln.name)}" data-change="lights.tlLaneName">`)}
      ${prop('Fixtures', select('lights.tlLaneGroup', [['', 'All fixtures'], ...g.groups.map(x => [x.id, x.name])], ln.group || ''))}
      ${prop('Role', select('lights.tlLaneRole', [['wash', 'Wash / pars'], ['movers', 'Moving heads'], ['strobe', 'Strobe hits']], ln.role), 'How Generate writes it')}
      <div class="row-acts panel-foot"><button type="button" class="btn sm ghost danger" data-act="lights.tlLaneDel">Delete lane</button></div>`);
  }
  return '';
}

export function timelineArea(g) {
  if (!tl.song) tl.song = g.tl_open || app.S.live.song || songsList()[0]?.id || null;
  if (tl.song && g.tl_open !== tl.song && tl.asked !== tl.song) { tl.asked = tl.song; send('light_tl_open', { song: tl.song }); }
  const t = openTimeline(), s = app.song(tl.song);
  const body = !s ? '<div class="empty small"><h2>No songs yet</h2><p>Add songs on the Lyrics page.</p></div>'
    : !t?.analysis?.sections ? `<div class="empty small">${ic('wave')}<h2>${g.analysing.includes(tl.song) ? 'Listening to the song…' : 'Analyse this song'}</h2>
        <p>${g.tl_songs[tl.song]?.audio || s.learned ? 'Project Live finds its beats, sections, energy and stems, then writes the lighting from your vibe.' : 'Choose the song’s audio file (or Teach it once on the Lyrics page), then Analyse.'}</p></div>`
    : `${transport(g, t)}${lanes(g, t)}`;
  return `${header(g, t, s)}${body}`;
}

// ---- the playhead and the time, smoothly ------------------------------------------------------------
let raf = 0;
function frame() {
  raf = 0;
  const ph = $('.page[data-page="lights"] .playhead-tl'), t = openTimeline();
  if (!ph || !t) return;
  const g = G(), a = audio(), L = app.lights?.tl;
  let pos = a && !a.paused ? a.currentTime : null;
  if (pos == null && L && L[0] === tl.song) pos = L[1] + (L[2] ? (performance.now() - (app.lights._at || performance.now())) / 1000 : 0);
  pos = pos ?? 0;
  ph.style.transform = `translateX(${140 + pos * tl.zoom}px)`;
  const tc = $('[data-keep="tc"]'); if (tc) tc.textContent = mmss(pos);
  if ((a && !a.paused) || g.tl_play.playing) raf = requestAnimationFrame(frame);
}
export function live() { if (app.lights) app.lights._at = performance.now(); if (!raf) raf = requestAnimationFrame(frame); }

// while the song plays here, keep the engine on the audio's clock
setInterval(() => {
  const a = audio();
  if (a && !a.paused && tl.song) send('light_tl_play', { song: tl.song, at: a.currentTime, playing: true });
}, 1000);

// ---- dragging clips --------------------------------------------------------------------------------
function snap(t) {
  const beats = openTimeline()?.analysis.beats || [];
  if (!tl.snap || !beats.length) return Math.max(0, t);
  let best = beats[0];
  for (const b of beats) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
  return Math.abs(best - t) * tl.zoom < 12 ? best : Math.max(0, t);
}
export function initTimelinePointer() {
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest('.page[data-page="lights"] .clip');
    if (!el) return;
    const t = openTimeline(), ln = t?.lanes.find(x => x.id === el.dataset.lane), c = ln?.clips.find(x => x.id === el.dataset.clip);
    if (!c) return;
    e.preventDefault();
    tl.sel = { lane: ln.id, clip: c.id };
    ui.stem = null;
    const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
    const x0 = e.clientX, s0 = c.start, e0 = c.end;
    let next = { start: s0, end: e0 }, moved = false;
    const move = ev => {
      const dt = (ev.clientX - x0) / tl.zoom;
      if (Math.abs(ev.clientX - x0) > 2) moved = true;
      if (mode === 'move') { const s = snap(s0 + dt); next = { start: s, end: s + (e0 - s0) }; }
      else if (mode === 'l') next = { start: Math.min(snap(s0 + dt), e0 - 0.1), end: e0 };
      else next = { start: s0, end: Math.max(snap(e0 + dt), s0 + 0.1) };
      el.style.left = next.start * tl.zoom + 'px'; el.style.width = (next.end - next.start) * tl.zoom + 'px';
    };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      if (moved) send('light_tl_clip', { song: tl.song, lane: ln.id, clip: { ...c, ...next } });
      app.render();
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
}

// ---- actions -------------------------------------------------------------------------------------------
const cur = () => { const t = openTimeline(), ln = t?.lanes.find(x => x.id === tl.sel?.lane); return { t, ln, c: ln?.clips.find(x => x.id === tl.sel?.clip) }; };
const saveClip = patch => { const { ln, c } = cur(); if (c) send('light_tl_clip', { song: tl.song, lane: ln.id, clip: { ...c, ...patch } }); };
const laneSet = fields => { const { ln } = cur(); if (ln) send('light_tl_lane', { song: tl.song, lane: ln.id, fields }); };
const timeAt = (el, e) => (e.clientX - el.querySelector('.lane-body').getBoundingClientRect().left) / tl.zoom;

export const actions = {
  tlSong: el => { tl.song = el.dataset.v; tl.sel = null; tl.vibe = null; audio()?.pause(); send('light_tl_open', { song: tl.song }); app.render(); },
  tlAudio: async () => { const p = await pickFiles('audio'); if (p[0]) send('light_tl_audio', { song: tl.song, path: p[0] }); },
  tlAnalyse: () => send('light_tl_analyse', { song: tl.song }),
  tlGenerate: () => { const v = $('#tlVibe')?.value.trim() || VIBE; tl.vibe = v; send('light_tl_generate', { song: tl.song, vibe: v }); },
  tlPlay: () => {
    const a = audio(), play = G().tl_play;
    if (play.song === tl.song && play.playing) { a?.pause(); send('light_tl_play', { song: tl.song, at: a && !a.paused ? a.currentTime : play.at, playing: false }); return; }
    const at = play.song === tl.song ? play.at : 0;
    if (a) { a.currentTime = at; a.play().catch(() => {}); }
    send('light_tl_play', { song: tl.song, at, playing: true });
    live();
  },
  tlStart: () => { const a = audio(); if (a) a.currentTime = 0; send('light_tl_play', { song: tl.song, at: 0, playing: !!(a && !a.paused) }); },
  tlSeek: (el, e) => {
    const at = Math.max(0, timeAt(el, e)), a = audio(), playing = !!(a && !a.paused);
    if (a) a.currentTime = at;
    send('light_tl_play', { song: tl.song, at, playing });
    live();
  },
  tlFollow: el => send('light_tl_follow', { on: el.checked }),
  tlSnap: el => { tl.snap = el.checked; },
  tlZoom: el => { tl.zoom = Number(el.value); throttle(() => app.render()); },
  tlLaneSel: el => { tl.sel = { lane: el.dataset.v }; ui.stem = null; app.render(); },
  tlLaneAdd: () => send('light_tl_lane', { song: tl.song, fields: { name: 'Lane', role: 'wash' } }),
  tlAddClip: (el, e) => {
    const at = snap(Math.max(0, (e.clientX - el.getBoundingClientRect().left) / tl.zoom)), bpm = openTimeline()?.analysis.bpm || 120;
    send('light_tl_clip', { song: tl.song, lane: el.dataset.lane, clip: { start: at, end: at + 4 * 60 / bpm, colors: ['#1e56ff', '#7a2cff'], level: 0.8, kind: 'look' } });
  },
  tlLaneName: el => laneSet({ name: el.value }),
  tlLaneGroup: el => laneSet({ group: el.value || null }),
  tlLaneRole: el => laneSet({ role: el.value }),
  tlLaneDel: () => { const { ln } = cur(); if (ln) { send('light_tl_lane_delete', { song: tl.song, lane: ln.id }); tl.sel = null; } },
  tlClipNum: el => saveClip({ [el.dataset.k]: Number(el.value) }),
  tlClipCol: el => { const { c } = cur(); if (c) { const cols = [...c.colors]; cols[Number(el.dataset.i)] = el.value; saveClip({ colors: cols }); } },
  tlClipColAdd: () => { const { c } = cur(); if (c) saveClip({ colors: [...c.colors, c.colors.at(-1)] }); },
  tlClipColDel: () => { const { c } = cur(); if (c && c.colors.length > 1) saveClip({ colors: c.colors.slice(0, -1) }); },
  tlClipLevel: (el, e) => { if (e.type === 'change') saveClip({ level: el.value / 100 }); },
  tlClipFrom: (el, e) => { if (e.type === 'change') saveClip({ from: el.value / 100 }); },
  tlClipRamp: el => { const { c } = cur(); if (c) saveClip({ from: el.checked ? 0 : null }); },
  tlClipFx: el => saveClip({ fx: el.value || null }),
  tlClipRate: el => saveClip({ rate: Number(el.dataset.v) }),
  tlClipDel: () => { const { ln, c } = cur(); if (c) { send('light_tl_clip_delete', { song: tl.song, lane: ln.id, clip: c.id }); tl.sel = { lane: ln.id }; } },
};
