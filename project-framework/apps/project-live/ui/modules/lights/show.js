// Lights › Show: everything you need while the band plays, on one page.
//   left    the rig and the songs
//   centre  the stage (the real beams), then (Tab switches, as in Ableton Live)
//           Arrangement  the song's timeline: vibe, transport, waveform and sections, the stems, the light lanes
//           Session      looks x fixture groups: launch a look on a group, or a whole row (a scene),
//                        on the next bar; Back to Arrangement hands the lights back to the song
//   right   whatever is selected: a clip or lane, a stem's reaction, fixtures (the programmer),
//           or else the cues and what the band is playing
import { app } from '/framework/core.js';
import { $$, esc, panel, prefs, prop, select, slider } from '/framework/kit.js';
import { G, cueName, send, throttle, ui } from './common.js';
import { programmer } from './live.js';
import { liveStage, markSelection, stageView } from './stage.js';
import { STEMS, inspector as clipInspector, left, openTimeline, timelineArea, tl } from './timeline.js';

const ACTION = { pump: 'Pump (dip and punch)', flash: 'Flash', sparkle: 'Sparkle', breathe: 'Breathe with its level', step: 'Move the colours along' };

function overlay(g) {
  const play = g.tl_play, s = app.song(play.song) || app.song(app.S.live.song);
  const sync = play.playing ? (play.by === 'band' ? '<span class="pill ok">Lighting in sync with the band</span>' : '<span class="pill accent">Playing</span>') : '';
  return `<div class="stage-bar"><div class="stage-now"><b>${esc(s?.title || 'No song')}</b>${sync}</div><span class="grow"></span>
      <div class="wild" title="How much the lights react to the band, from chilled to wild">${slider('lights.wild', Math.round(g.reactive * 100), { label: 'Wild' })}</div>
      <button type="button" class="btn sm ${ui.arrange ? 'on' : ''}" data-act="lights.arrangeStage" title="Drag fixtures to where they hang">Arrange</button>
      <button type="button" class="btn sm ${g.blackout ? 'red' : ''}" data-act="lights.blackout">${g.blackout ? 'Blackout on' : 'Blackout'}</button>
      <button type="button" class="btn sm" data-act="lights.flash">Flash</button>
      <button type="button" class="btn sm" data-act="lights.tap" title="Tap on the beat (T)"><span class="beat" data-keep="beat"><i></i><i></i><i></i><i></i></span><b data-keep="bpm">${Math.round(g.bpm)}</b></button>
    </div>`;
}

function stemRule(g, p) {
  const r = g.react[p];
  return panel(`${STEMS[p][0]} · how the lights react`, `
    ${prop('Listen to it', `<input type="checkbox" class="switch" data-change="lights.stemOn" data-v="${p}" ${r.on ? 'checked' : ''} aria-label="React to the ${p}">`)}
    ${prop('Reaction', select('lights.stemAction', g.react_actions.map(a => [a, ACTION[a]]), r.action, `data-v="${p}"`))}
    ${prop('Fixtures', select('lights.stemGroup', [['', 'All fixtures'], ...g.groups.map(x => [x.id, x.name])], r.group || '', `data-v="${p}"`))}
    <div class="prop">${slider('lights.stemAmount', Math.round(r.amount * 100), { label: 'Amount', attrs: `data-v="${p}"` })}</div>
    ${r.action === 'flash' ? prop('Colour', `<label class="color-dot big"><input type="color" value="${r.color || '#ffffff'}" data-change="lights.stemColor" data-v="${p}"></label>`) : ''}
    <p class="hint pad">Live: heard from the band as it plays. While a timeline plays here: from the song's analysed stems.</p>`,
    `<button type="button" class="btn xs" data-act="lights.stemSel" data-v="${p}">Done</button>`);
}

function liveParts(g) {
  return panel('The band, part by part', `<div class="parts">${g.parts.map(p => `<button type="button" class="part ${g.react[p].on ? '' : 'off'} ${ui.stem === p ? 'sel' : ''}"
      style="--sc:${STEMS[p][1]}" data-act="lights.stemSel" data-v="${p}"><span>${STEMS[p][0]}</span><i class="smeter" data-keep="sm-${p}"><i></i></i>
      <small>${g.react[p].on ? esc(ACTION[g.react[p].action].split(' (')[0]) : 'Muted'}</small></button>`).join('')}
      <button type="button" class="part ${g.eq.on ? '' : 'off'} ${ui.stem === 'eq' ? 'sel' : ''}" style="--sc:#35e07a" data-act="lights.stemSel" data-v="eq">
        <span>EQ</span><i class="smeter" data-keep="sm-eq"><i></i></i><small>${g.eq.on ? 'Across the rig' : 'Off'}</small></button></div>`);
}

function eqRule(g) {
  const r = g.eq;
  return panel('EQ · the sound across the rig', `
    <div class="eqm pad" data-keep="eqm">${'<i></i>'.repeat(8)}</div>
    ${prop('On the lights', `<input type="checkbox" class="switch" data-change="lights.eqSet" data-k="on" ${r.on ? 'checked' : ''} aria-label="Show the EQ on the lights">`)}
    ${prop('Fixtures', select('lights.eqSet', [['', 'All fixtures'], ...g.groups.map(x => [x.id, x.name])], r.group || '', 'data-k="group"'))}
    <div class="prop">${slider('lights.eqAmount', Math.round(r.amount * 100), { label: 'Amount' })}</div>
    <p class="hint pad">Lowest frequencies on the left of the stage, highest on the right; each fixture shows the band under it, in the colours of the look that is playing.</p>`,
    '<button type="button" class="btn xs" data-act="lights.stemSel" data-v="eq">Done</button>');
}

// ---- Session view ----------------------------------------------------------------------------
function session(g) {
  const main = g.cuelists[0];
  const cell = (gid, c, i) => {
    const cols = g.looks[i]?.colors || ['#333'];
    return `<button type="button" class="clip" data-act="lights.launch" data-g="${esc(gid)}" data-c="${esc(c.id)}" style="--a:${cols[0]};--b:${cols.at(-1)}"
      title="Launch ${esc(c.name)} on the next ${g.quantize === 'none' ? 'frame' : g.quantize}">${esc(c.name)}</button>`;
  };
  const rows = main.cues.map((c, i) => g.groups.map(x => cell(x.id, c, i)).join('')
    + `<button type="button" class="clip scene" data-act="lights.launch" data-g="" data-c="${esc(c.id)}" style="--a:${(g.looks[i]?.colors || ['#333'])[0]};--b:#000">Scene ${i + 1}</button>`).join('');
  const stops = g.groups.map(x => `<button type="button" class="clip stop" data-act="lights.launch" data-g="${esc(x.id)}" data-c="" aria-label="Stop ${esc(x.name)}">■</button>`).join('');
  return `<div class="session">
    <div class="session-head">${viewSwitch()}<span class="grow"></span>
      <span class="muted small">Launch on</span>${select('lights.quantize', [['bar', '1 Bar'], ['beat', '1 Beat'], ['none', 'Now']], g.quantize)}
      <button type="button" class="btn sm" data-act="lights.launch" data-g="" data-c="" title="Stop every clip: the song's lighting takes over again">Back to Arrangement</button></div>
    ${g.groups.length && main.cues.length ? `<div class="session-grid" style="--cols:${g.groups.length}">
      ${g.groups.map(x => `<div class="ses-col">${esc(x.name)}</div>`).join('')}<div class="ses-col">Scenes</div>
      ${rows}${stops}<span></span></div>`
    : '<div class="empty"><p class="hint">Make fixture groups (Setup › Patch) and looks (Setup › Cues) to launch them here.</p></div>'}</div>`;
}

const viewSwitch = () => `<div class="view-switch" role="tablist" title="Tab switches">${[['arrangement', 'Arrangement'], ['session', 'Session']].map(([v, t]) =>
  `<button type="button" role="tab" class="${ui.view === v ? 'sel' : ''}" aria-selected="${ui.view === v}" data-act="lights.view" data-v="${v}">${t}</button>`).join('')}</div>`;

export function toggleView() { ui.view = ui.view === 'session' ? 'arrangement' : 'session'; prefs.set('lights.view', ui.view); app.render(); }

function cues(g) {
  const main = g.cuelists[0], cur = g.playing[main.id]?.index;
  return panel(main.name, `<div class="cue-grid">${main.cues.map((c, i) => {
    const cols = g.looks[i]?.colors || ['#000000'];
    return `<button type="button" class="cue-btn ${i === cur ? 'sel' : ''}" data-act="lights.goCue" data-v="${esc(c.id)}" style="--a:${cols[0]};--b:${cols.at(-1)}">${esc(c.name)}</button>`;
  }).join('') || '<p class="hint pad">No cues yet</p>'}</div>
    <div class="row-acts panel-foot"><button type="button" class="btn sm" data-act="lights.back" data-v="${esc(main.id)}" ${cur ? '' : 'disabled'}>Back</button>
      <button type="button" class="btn sm go" data-act="lights.go" data-v="${esc(main.id)}">GO</button><span class="muted small">Now: ${esc(cueName(main, cur))}</span></div>`);
}

function rightPanel(g) {
  const t = openTimeline();
  if (tl.sel && t) return clipInspector(g, t);
  if (ui.stem === 'eq') return eqRule(g);
  if (ui.stem) return stemRule(g, ui.stem);
  if (ui.sel.size) return programmer();
  return liveParts(g) + cues(g);
}

export function render() {
  const g = G();
  return `<div class="split show-split">${left(g)}
    <div class="show-main">
      <div class="stage-wrap">${stageView()}${overlay(g)}</div>
      <div class="tl-main">${ui.view === 'session' ? session(g) : `<div class="tl-view">${viewSwitch()}</div>${timelineArea(g)}`}</div>
    </div>
    <aside class="side right"><div class="scroll">${rightPanel(g)}</div></aside></div>`;
}

export function live() {
  liveStage();
  markSelection();
  const S = app.lights?.stems || {};
  for (const [p, [level, env]] of Object.entries(S)) {
    for (const m of $$(`[data-keep="sm-${p}"]`)) {
      m.firstElementChild.style.width = Math.round(Math.min(1, level) * 100) + '%';
      m.classList.toggle('hit', env > 0.5);
    }
  }
  const eq = app.lights?.eq || [];
  for (const m of $$('[data-keep="sm-eq"]')) m.firstElementChild.style.width = Math.round(Math.max(0, ...eq) * 100) + '%';
  for (const m of $$('[data-keep="eqm"]')) [...m.children].forEach((b, k) => { b.style.transform = `scaleY(${Math.min(1, eq[k] || 0).toFixed(3)})`; });
  const L = app.lights || {}, queued = new Set((L.queued || []).map(q => `${q[1]}|${q[2] ?? ''}`));
  for (const el of $$('.clip[data-g]')) {
    const gid = el.dataset.g, c = el.dataset.c;
    if (!gid || !c) continue;
    el.classList.toggle('playing', L.session?.[gid] === c);
    el.classList.toggle('queued', queued.has(`${gid}|${c}`));
  }
  const beat = app.lights?.beat ?? 0, b = Math.floor(beat) % 4;
  for (const el of $$('[data-keep="beat"]')) [...el.children].forEach((d, k) => d.classList.toggle('on', k === b && beat % 1 < 0.35));
  for (const el of $$('[data-keep="bpm"]')) el.textContent = Math.round(app.lights?.bpm ?? G().bpm);
}

const rule = (p, patch) => send('light_set', { key: 'react', value: { part: p, ...patch } });
export const actions = {
  stemSel: el => { ui.stem = ui.stem === el.dataset.v ? null : el.dataset.v; tl.sel = null; app.render(); },
  stemMute: (el, e) => { e.stopPropagation(); rule(el.dataset.v, { on: !G().react[el.dataset.v].on }); },
  stemOn: el => rule(el.dataset.v, { on: el.checked }),
  stemAction: el => rule(el.dataset.v, { action: el.value }),
  stemGroup: el => rule(el.dataset.v, { group: el.value || null }),
  stemAmount: (el, e) => { if (e.type === 'change') rule(el.dataset.v, { amount: el.value / 100 }); },
  stemColor: el => rule(el.dataset.v, { color: el.value }),
  eqSet: el => send('light_set', { key: 'eq', value: { [el.dataset.k]: el.type === 'checkbox' ? el.checked : (el.value || null) } }),
  eqAmount: (el, e) => { if (e.type === 'change') send('light_set', { key: 'eq', value: { amount: el.value / 100 } }); },
  view: el => { if (ui.view !== el.dataset.v) toggleView(); },
  launch: el => send('light_launch', { group: el.dataset.g || null, cue: el.dataset.c || null }),
  quantize: el => send('light_set', { key: 'quantize', value: el.value }),
  wild: (el, e) => { const go = () => send('light_set', { key: 'reactive', value: el.value / 100 }); if (e.type === 'input') throttle(go); else go(); },
};
