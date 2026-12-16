'use strict';
// Part of the operator window (see main.js for the load order).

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
for (const id of ['songBar', 'plSelect', 'playlist', 'library', 'mediaMini', 'doc', 'insp', 'inputs', 'page']) {
  let last = null;
  Object.defineProperty(document.getElementById(id), 'innerHTML', {
    get() { return domHTML.get.call(this); },
    set(v) { if (v !== last) { last = v; domHTML.set.call(this, v); } },
  });
}
if (pl) document.documentElement.classList.add(pl.shell || 'desktop');

let send = () => {};  // set by main.js once the WebSocket module has loaded
const song = id => L.songs.find(s => s.id === id);

const mediaItem = id => L.media.find(m => m.id === id);
const activePl = () => L.playlists.lists.find(p => p.id === L.playlists.active) || L.playlists.lists[0];

function onMessage(m) {
  if (m.type === 'library') { L = m; if (!S) return; renderSidebar(); renderDoc(); renderInspector(); renderSongBar(); renderPage(); }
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
  renderToolbar(); renderSongBar(); renderSidebar(); renderDoc(); renderMonitors(); renderInspector(); renderDock(); renderLive(); syncPadAuto(); renderPage();
}
