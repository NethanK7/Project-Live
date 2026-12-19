// Lights › what every tab shares: the console's state, the selection, small helpers.
import { app } from '/framework/core.js';
import { prefs } from '/framework/kit.js';

export const G = () => app.S.lighting;
export const send = (type, x = {}) => app.send({ type, ...x });

// The operator's choices on this computer.
export const ui = {
  tab: prefs.get('lights.tab', 'show'),
  view: prefs.get('lights.view', 'arrangement'), // the centre of Show: arrangement (the song) | session (launch looks)
  stem: null,                                     // the part (kick, snare...) open in the inspector
  sel: new Set(prefs.get('lights.sel', [])),      // selected fixture ids
  list: null,                                     // cue list open on the Cues tab
  recList: null,                                  // where Record stores
  universe: 1,                                    // universe shown on the Patch map and the monitor
  arrange: false,                                 // drag fixtures around the stage plot
  fxType: 'wave', fxRate: 1,
};

export function setTab(t) { ui.tab = t; prefs.set('lights.tab', t); app.render(); }
export function select(ids) { ui.sel = new Set(ids); prefs.set('lights.sel', [...ui.sel]); app.render(); }
export const selected = () => G().fixtures.filter(f => ui.sel.has(f.id)).map(f => f.id);

export const profiles = () => Object.fromEntries([...G().builtin, ...G().profiles].map(p => [p.id, p]));
export const fixture = id => G().fixtures.find(f => f.id === id);
export const footprint = f => profiles()[f.profile]?.channels.length || 0;
// attributes any of these fixtures has (what the programmer can set)
export function attrsOf(ids) {
  const P = profiles(), out = new Set();
  for (const id of ids) P[fixture(id)?.profile]?.channels.forEach(c => out.add(c.attr));
  return out;
}
export const listOf = id => G().cuelists.find(l => l.id === id);
export const openList = () => listOf(ui.list) || G().cuelists[0];
export const cueName = (l, i) => (i == null ? '—' : l.cues[i]?.name ?? '—');

// A stable colour per fixture type, for the universe map.
export const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 45%)`; };

// Limit how often a dragged control talks to the engine (about 20 a second).
let last = 0;
export function throttle(fn) { const now = performance.now(); if (now - last > 45) { last = now; fn(); } }

export const SWATCHES = [['#ff0000', 'Red'], ['#ff5a00', 'Orange'], ['#ffb000', 'Amber'], ['#ffee00', 'Yellow'], ['#00ff40', 'Green'], ['#00ffd0', 'Cyan'],
  ['#0040ff', 'Blue'], ['#5a00ff', 'Congo'], ['#c000ff', 'Purple'], ['#ff00a0', 'Magenta'], ['#ffd8a8', 'Warm white'], ['#ffffff', 'White']];
