// Lights › Show: everything you need while the band plays, on one page.
//   left    the rig and the songs
//   centre  the stage (the real beams), then the song's timeline: vibe, transport, waveform and
//           sections, the stems (mute what the lights should ignore), the light lanes
//   right   whatever is selected: a clip or lane, a stem's reaction, fixtures (the programmer),
//           or else the cues and what the band is playing
import { app } from '/framework/core.js';
import { $$, esc, panel, prop, select, slider } from '/framework/kit.js';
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
      <small>${g.react[p].on ? esc(ACTION[g.react[p].action].split(' (')[0]) : 'Muted'}</small></button>`).join('')}</div>`);
}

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
  if (ui.stem) return stemRule(g, ui.stem);
  if (ui.sel.size) return programmer();
  return liveParts(g) + cues(g);
}

export function render() {
  const g = G();
  return `<div class="split show-split">${left(g)}
    <div class="show-main">
      <div class="stage-wrap">${stageView()}${overlay(g)}</div>
      <div class="tl-main">${timelineArea(g)}</div>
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
  wild: (el, e) => { const go = () => send('light_set', { key: 'reactive', value: el.value / 100 }); if (e.type === 'input') throttle(go); else go(); },
};
