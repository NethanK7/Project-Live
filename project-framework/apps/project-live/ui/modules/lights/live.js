// Lights › Live: the stage plot (select fixtures), the programmer, the playbacks and the masters.
import { app } from '/framework/core.js';
import { $, $$, esc, ic, panel, select, slider } from '/framework/kit.js';
import { G, SWATCHES, attrsOf, cueName, profiles, select as setSel, selected, send, throttle, ui } from './common.js';

const OTHER = a => !['dim', 'r', 'g', 'b', 'w', 'a', 'uv', 'pan', 'tilt', 'ch'].includes(a);
const RATES = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4']];
const prog = values => send('light_prog', { fixtures: selected(), values });

export function stagePlot() {
  const g = G(), P = profiles(), clash = new Set(g.clashes);
  return `<div class="plot ${ui.arrange ? 'arrange' : ''}" data-act="lights.plotClick">
      ${g.fixtures.map(f => `<button type="button" class="lamp ${ui.sel.has(f.id) ? 'sel' : ''} ${P[f.profile]?.kind === 'mover' ? 'mover' : ''} ${clash.has(f.id) ? 'clash' : ''}"
        style="left:${(f.x * 100).toFixed(2)}%;top:${(f.y * 100).toFixed(2)}%" data-act="lights.lamp" data-v="${f.id}" data-key="f${f.id}" title="${esc(f.name)} · U${f.universe}.${f.address}">
        <i class="glow" data-keep="g"></i><i class="aim" data-keep="a"></i><span>${f.id}</span></button>`).join('')}
      ${g.fixtures.length ? '' : '<p class="hint">No fixtures yet: patch some on the Patch tab.</p>'}
    </div>`;
}

function selectionBar() {
  const g = G(), all = ui.sel.size && ui.sel.size === g.fixtures.length;
  const isGroup = gr => gr.fixtures.length && gr.fixtures.length === ui.sel.size && gr.fixtures.every(i => ui.sel.has(i));
  return `<div class="selbar">
    <button type="button" class="chip ${all ? 'on' : ''}" data-act="lights.selAll">All</button>
    ${g.groups.map(gr => `<button type="button" class="chip ${isGroup(gr) ? 'on' : ''}" data-act="lights.selGroup" data-v="${esc(gr.id)}">${esc(gr.name)}</button>`).join('')}
    <span class="grow"></span>
    <span class="muted small">${ui.sel.size ? `${ui.sel.size} selected` : 'Click fixtures (⇧ to add), or a group'}</span>
    <button type="button" class="btn xs ghost" data-act="lights.selNone" ${ui.sel.size ? '' : 'disabled'}>Deselect</button>
    <button type="button" class="btn xs ${ui.arrange ? 'on' : ''}" data-act="lights.arrange" title="Drag fixtures to where they hang">Arrange</button>
  </div>`;
}

export function programmer() {
  const g = G(), ids = selected(), has = attrsOf(ids);
  const clear = Object.keys(g.programmer).length || g.prog_fx.length
    ? '<div class="row-acts panel-foot"><button type="button" class="btn sm" data-act="lights.clear">Clear programmer</button></div>' : '';
  if (!ids.length) return panel('Programmer', `<p class="hint pad">Select fixtures on the stage to set their intensity, colour and position. What you set here wins over the cues until you press Clear.</p>${clear}`);
  const pv = g.programmer[String(ids[0])] || {};
  const pct = a => Math.round((pv[a] ?? 0) * 100);
  const hex = '#' + ['r', 'g', 'b'].map(a => Math.round((pv[a] ?? 1) * 255).toString(16).padStart(2, '0')).join('');
  const mover = has.has('pan') || has.has('tilt');
  return panel(`Programmer · ${ids.length} fixture${ids.length === 1 ? '' : 's'}`, `
      <div class="prop">${slider('lights.progAttr', pct('dim'), { label: 'Intensity', attrs: 'data-k="dim"' })}</div>
      <div class="quick">${[0, 25, 50, 75, 100].map(v => `<button type="button" class="btn xs" data-act="lights.progSet" data-k="dim" data-v="${v / 100}">${v === 100 ? 'Full' : v ? v + '%' : 'Out'}</button>`).join('')}</div>
      ${has.has('r') || has.has('uv') ? `<div class="swatch-grid">${SWATCHES.map(([c, n]) => `<button type="button" class="sw" style="--c:${c}" data-act="lights.progHex" data-v="${c}" title="${n}" aria-label="${n}"></button>`).join('')}
        <label class="sw pick" title="Any colour"><input type="color" value="${hex}" data-input="lights.progColor" aria-label="Colour"></label></div>` : ''}
      ${['w', 'a', 'uv'].filter(a => has.has(a)).map(a => `<div class="prop">${slider('lights.progAttr', pct(a), { label: g.attrs[a], attrs: `data-k="${a}"` })}</div>`).join('')}
      ${mover ? `<div class="xy-wrap"><div class="xy" data-xy title="Drag to aim"><i style="left:${(pv.pan ?? 0.5) * 100}%;top:${(1 - (pv.tilt ?? 0.5)) * 100}%"></i><span>Pan ↔ · Tilt ↕</span></div>
        <div class="stack tight"><button type="button" class="btn xs" data-act="lights.progPos" data-v="0.5,0.5">Centre</button>
          <button type="button" class="btn xs" data-act="lights.progPos" data-v="0.5,1">Up</button><button type="button" class="btn xs" data-act="lights.progPos" data-v="0.5,0.15">Floor</button></div></div>` : ''}
      ${[...has].filter(OTHER).map(a => `<div class="prop">${slider('lights.progAttr', pct(a), { label: g.attrs[a] || a, attrs: `data-k="${a}"` })}</div>`).join('')}
      <div class="fx-add"><span class="label-sm">Effect</span>${select('lights.fxType', Object.entries(g.fx_types).filter(([t]) => g.fx_moves[t] !== 'position' || mover), ui.fxType)}
        <div class="seg sm">${RATES.map(([v, l]) => `<button type="button" data-act="lights.fxRate" data-v="${v}" class="${ui.fxRate === v ? 'sel' : ''}" title="${v} cycle${v === 1 ? '' : 's'} per beat">${l}</button>`).join('')}</div>
        <button type="button" class="btn sm" data-act="lights.fxAdd">${ic('plus', 'sm')}Add</button></div>
      ${g.prog_fx.length ? `<div class="chips pad">${g.prog_fx.map((f, i) => `<button type="button" class="chip" data-act="lights.fxRemove" data-v="${i}" title="Remove">${esc(g.fx_types[f.type])} · ${f.fixtures.length} ${ic('x', 'sm')}</button>`).join('')}</div>` : ''}
      <div class="record">${select('lights.recList', g.cuelists.map(l => [l.id, l.name]), ui.recList || g.cuelists[0].id, 'aria-label="Record into"')}
        <input class="field" id="recName" placeholder="Cue name" data-enter="lights.record" autocomplete="off">
        <button type="button" class="btn sm red" data-act="lights.record" title="Store what is on stage now as a new cue">${ic('record', 'sm')}Record</button></div>
      <div class="row-acts panel-foot"><button type="button" class="btn sm" data-act="lights.clear">Clear</button><span class="muted small">hands the fixtures back to the cues</span></div>`, '<button type="button" class="btn xs" data-act="lights.selNone" title="Deselect the fixtures">Done</button>');
}

export function playbacks() {
  const g = G();
  return `<div class="playbacks">${g.cuelists.map(l => {
    const st = g.playing[l.id] || {}, i = st.index;
    const next = l.cues.length ? (i == null ? 0 : i + 1 < l.cues.length ? i + 1 : l.loop ? 0 : null) : null;
    return `<article class="pb ${st.active ? 'on' : ''}" data-key="pb-${esc(l.id)}">
      <header><b>${esc(l.name)}</b>${l.chase.on ? `<span class="pill accent">Chase ${l.chase.beats}</span>` : ''}</header>
      <div class="pb-cue"><span class="label-sm">Now</span><span class="t">${esc(cueName(l, i))}</span></div>
      <div class="pb-cue next"><span class="label-sm">Next</span><span class="t">${esc(cueName(l, next))}</span></div>
      <div class="bar" data-keep="pb-${esc(l.id)}"><i></i></div>
      <div class="pb-btns"><button type="button" class="btn sm" data-act="lights.back" data-v="${esc(l.id)}" ${i ? '' : 'disabled'}>Back</button>
        <button type="button" class="btn go" data-act="lights.go" data-v="${esc(l.id)}" ${l.cues.length ? '' : 'disabled'}>GO</button>
        <button type="button" class="btn sm ghost" data-act="lights.release" data-v="${esc(l.id)}" ${st.active ? '' : 'disabled'} title="Fade this list out">Off</button></div>
      <input type="range" min="0" max="100" value="${Math.round(l.fader * 100)}" data-input="lights.fader" data-change="lights.fader" data-v="${esc(l.id)}" aria-label="${esc(l.name)} fader">
    </article>`;
  }).join('')}</div>`;
}

export function masters() {
  const g = G();
  return `<div class="masters">
    <div class="gm">${slider('lights.master', Math.round(g.master * 100), { label: 'Master' })}</div>
    <button type="button" class="btn big ${g.blackout ? 'red' : ''}" data-act="lights.blackout">${g.blackout ? 'Blackout on' : 'Blackout'}</button>
    <button type="button" class="btn big" data-act="lights.flash" title="Hit every light (at most 3 a second)">Flash</button>
    <div class="tempo"><span class="beat" data-keep="beat"><i></i><i></i><i></i><i></i></span><b data-keep="bpm">${Math.round(g.bpm)}</b>
      <small>BPM · ${esc({ ai: 'from the band', tap: 'tapped', manual: 'set' }[g.tempo.source])}</small>
      <button type="button" class="btn" data-act="lights.tap" title="Tap on the beat (T)">Tap</button></div>
  </div>`;
}

export const render = () => `<div class="split two">
    <div class="main-scroll lt-live">${selectionBar()}${stagePlot()}${masters()}${playbacks()}</div>
    <aside class="side right"><div class="scroll">${programmer()}</div></aside></div>`;

// ---- fast updates (10 a second): lamp colours and aim, playback progress, the beat -------------------
export function live() {
  const g = G(), L = app.lights || {};
  if (!g) return;
  const index = new Map(g.fixtures.map((f, k) => [f.id, k]));
  for (const el of $$('.page[data-page="lights"] .lamp, .page[data-page="lyrics"] .rig i')) {
    const k = index.get(Number(el.dataset.v ?? el.dataset.f));
    if (k == null) continue;
    const c = L.rgb?.[k] || g.rgb?.[k] || [0, 0, 0], m = Math.max(...c) || 1;
    const glow = el.querySelector('.glow') || el;
    glow.style.setProperty('--c', `rgb(${c.map(v => Math.round(v / m * 255)).join(',')})`);   // the hue at full; brightness as opacity
    glow.style.setProperty('--o', (Math.max(...c) / 255).toFixed(3));
    const aim = el.querySelector('.aim'), pos = L.pos?.[k];
    if (aim && pos) aim.style.transform = `rotate(${(pos[0] - 0.5) * 300}deg) scaleY(${(0.3 + pos[1] * 0.9).toFixed(2)})`;
  }
  for (const [id, [i, p]] of Object.entries(L.lists || {})) {
    const bar = $(`[data-keep="pb-${CSS.escape(id)}"] i`);
    if (bar) bar.style.width = (i == null ? 0 : p * 100) + '%';
  }
  const beat = L.beat ?? 0, b = Math.floor(beat) % 4;
  for (const el of $$('[data-keep="beat"]')) [...el.children].forEach((d, k) => d.classList.toggle('on', k === b && beat % 1 < 0.35));
  for (const el of $$('[data-keep="bpm"]')) el.textContent = Math.round(L.bpm ?? g.bpm);
}

// ---- dragging: the XY pad aims movers; with Arrange on, fixtures move on the plot -------------------
export function initPointer() {
  document.addEventListener('pointerdown', e => {
    const pad = e.target.closest('.page[data-page="lights"] [data-xy]');
    const lamp = ui.arrange && e.target.closest('.page[data-page="lights"] .plot .lamp');
    if (!pad && !lamp) return;
    e.preventDefault();
    const box = (pad || lamp.parentElement).getBoundingClientRect();
    const at = ev => [Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (ev.clientY - box.top) / box.height))];
    const move = ev => {
      const [x, y] = at(ev);
      if (pad) { pad.querySelector('i').style.cssText = `left:${x * 100}%;top:${y * 100}%`; throttle(() => prog({ pan: x, tilt: 1 - y })); }
      else { lamp.style.left = x * 100 + '%'; lamp.style.top = y * 100 + '%'; }
    };
    const up = ev => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      const [x, y] = at(ev);
      if (lamp) send('light_fixture', { id: Number(lamp.dataset.v), fields: { x, y } }); else prog({ pan: x, tilt: 1 - y });
    };
    move(e);
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
}

export const actions = {
  lamp: (el, e) => {
    e.stopPropagation();
    if (ui.arrange) return;
    const id = Number(el.dataset.v), add = e.shiftKey || e.metaKey || e.ctrlKey;
    const next = new Set(add ? ui.sel : []);
    if (add && ui.sel.has(id)) next.delete(id); else next.add(id);
    setSel([...next]);
  },
  plotClick: (el, e) => { if (!ui.arrange && e.target === el) setSel([]); },
  selAll: () => setSel(G().fixtures.map(f => f.id)),
  selNone: () => setSel([]),
  selGroup: el => setSel(G().groups.find(g => g.id === el.dataset.v)?.fixtures || []),
  arrange: () => { ui.arrange = !ui.arrange; app.render(); },
  progAttr: (el, e) => { const send = () => prog({ [el.dataset.k]: el.value / 100 }); if (e.type === 'input') throttle(send); else send(); },
  progSet: el => prog({ [el.dataset.k]: Number(el.dataset.v) }),
  progHex: el => {      // picking a colour on dark fixtures also brings them up, as on a real desk
    const lit = selected().some(id => (G().programmer[String(id)]?.dim ?? 0) > 0);
    prog({ hex: el.dataset.v, ...(lit ? {} : { dim: 1 }) });
  },
  progColor: el => throttle(() => prog({ hex: el.value })),
  progPos: el => { const [pan, tilt] = el.dataset.v.split(',').map(Number); prog({ pan, tilt }); },
  clear: () => send('light_clear'),
  fxType: el => { ui.fxType = el.value; },
  fxRate: el => { ui.fxRate = Number(el.dataset.v); app.render(); },
  fxAdd: () => send('light_fx', { fx: { type: ui.fxType, fixtures: selected(), rate: ui.fxRate, spread: 1, size: 0.9, colors: ['#ff0000', '#ffb000', '#00ff40', '#0040ff', '#c000ff'] } }),
  fxRemove: el => send('light_fx_remove', { index: Number(el.dataset.v) }),
  recList: el => { ui.recList = el.value; },
  record: () => { const n = $('#recName'); send('light_record', { list: ui.recList || G().cuelists[0].id, name: n?.value || null }); if (n) n.value = ''; },
  go: el => send('light_go', { list: el.dataset.v }),
  back: el => send('light_back', { list: el.dataset.v }),
  release: el => send('light_release', { list: el.dataset.v }),
  fader: (el, e) => { const go = () => send('light_list', { list: el.dataset.v, fields: { fader: el.value / 100 } }); if (e.type === 'input') throttle(go); else go(); },
  master: (el, e) => { const go = () => send('light_set', { key: 'master', value: el.value / 100 }); if (e.type === 'input') throttle(go); else go(); },
  blackout: () => send('light_set', { key: 'blackout', value: !G().blackout }),
  flash: () => send('light_set', { key: 'flash', value: true }),
  tap: () => send('light_tap'),
};
