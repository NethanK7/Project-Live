// Lights › Beat: the tempo (from the band, tapped or typed) and the step sequencer, a drum machine
// for light: each track hits (or holds) a set of fixtures on the steps you switch on.
import { app } from '/framework/core.js';
import { esc, ic, panel, seg, slider, toggle } from '/framework/kit.js';
import { G, selected, send, ui } from './common.js';

// Patterns for 16 steps (four beats of sixteenths); shorter or longer sequences repeat them.
const PATTERNS = {
  'Four on the floor': [0, 4, 8, 12], 'Backbeat': [4, 12], 'Off-beats': [2, 6, 10, 14], 'Eighths': [0, 2, 4, 6, 8, 10, 12, 14],
  'Gallop': [0, 3, 4, 8, 11, 12], 'Build': [0, 4, 8, 10, 12, 13, 14, 15], 'Clear': [],
};
const RES = [[1, '¼ notes'], [2, '⅛ notes'], [4, '16ths']];

function tracks(g) {
  const s = g.sequencer;
  if (!s.tracks.length) return `<div class="empty small"><h2>No tracks yet</h2><p>Select fixtures on the Live tab, then add a track: it will hit them on the steps you choose.</p></div>`;
  return `<div class="seq" style="--steps:${s.steps}">
    <div class="seq-head"><span></span><div class="steps-h">${Array.from({ length: s.steps }, (_, i) => `<span>${i % s.per_beat === 0 ? i / s.per_beat + 1 : ''}</span>`).join('')}</div></div>
    ${s.tracks.map((t, ti) => `<div class="track" data-key="t${ti}">
      <div class="tr-info">
        <input class="field" value="${esc(t.name)}" data-change="lights.trName" data-v="${ti}" aria-label="Track name">
        <div class="tr-row">${seg('lights.trAction', [['flash', 'Hit'], ['hold', 'Hold']], t.action, `data-t="${ti}"`, 'sm')}
          <label class="color-dot" title="Colour (leave white for the cue's own colour)"><input type="color" value="${t.color || '#ffffff'}" data-change="lights.trColor" data-v="${ti}"></label>
          <button type="button" class="btn xs ghost" data-act="lights.trAssign" data-v="${ti}" title="Use the fixtures selected on the Live tab">${t.fixtures.length} fx</button>
          <button type="button" class="btn xs ghost icon" data-act="lights.trDelete" data-v="${ti}" aria-label="Delete track">${ic('trash', 'sm')}</button></div>
        <div class="tr-row">${Object.keys(PATTERNS).map(p => `<button type="button" class="chip mini" data-act="lights.trPattern" data-v="${ti}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
      </div>
      <div class="steps">${t.steps.map((on, si) => `<button type="button" class="step ${on ? 'on' : ''} ${si % s.per_beat === 0 ? 'beat' : ''}" data-act="lights.step" data-v="${ti}" data-s="${si}" aria-label="Step ${si + 1}"></button>`).join('')}</div>
    </div>`).join('')}
    <div class="playhead" data-keep="ph"></div>
  </div>`;
}

export function render() {
  const g = G(), t = g.tempo, s = g.sequencer;
  return `<div class="split two">
    <div class="main-scroll">
      <div class="page-head"><h1>Sequencer</h1><span class="sub">Make the lights play with the band</span><span class="grow"></span>
        ${toggle('lights.seqOn', s.on, 'Sequencer on')}<span class="muted small">${s.on ? 'Playing' : 'Off'}</span></div>
      <div class="row-acts seq-opts"><span class="label-sm">Steps</span>${seg('lights.seqSteps', [[8, '8'], [16, '16'], [32, '32']], s.steps, '', 'sm')}
        <span class="label-sm">Each step</span>${seg('lights.seqRes', RES, s.per_beat, '', 'sm')}<span class="grow"></span>
        <button type="button" class="btn sm" data-act="lights.trAdd" ${selected().length ? '' : 'disabled title="Select fixtures on the Live tab first"'}>${ic('plus', 'sm')}Track from selection</button></div>
      ${tracks(g)}
      <p class="hint">Hit: the fixtures flash on the step and fall away, like a drum. Hold: they show the track's colour while the step is on. Flashes never come faster than 3 a second, whatever the tempo.</p>
    </div>
    <aside class="side right"><div class="scroll">
      ${panel('Tempo', `<div class="tempo-big"><span class="beat" data-keep="beat"><i></i><i></i><i></i><i></i></span><b data-keep="bpm">${Math.round(g.bpm)}</b><small>BPM</small></div>
        <div class="stack">${seg('lights.tempoSrc', [['ai', 'Band'], ['tap', 'Tap'], ['manual', 'Set']], t.source, '', 'full')}
          <button type="button" class="btn big" data-act="lights.tap">Tap on the beat</button>
          ${slider('lights.bpm', Math.round(t.bpm), { min: 40, max: 240, label: 'BPM', unit: '' })}
          <p class="hint">From the band: the tempo the AI hears while listening (it falls back to the BPM below). Tap a few times on the beat to take over.</p></div>`)}
      ${panel('Running effects', g.prog_fx.length ? `<div class="chips pad">${g.prog_fx.map((f, i) => `<button type="button" class="chip" data-act="lights.fxRemove" data-v="${i}">${esc(g.fx_types[f.type])} · ${f.rate}/beat ${ic('x', 'sm')}</button>`).join('')}</div>`
        : '<p class="hint pad">Add effects to a selection on the Live tab. Record them into a cue to keep them.</p>')}
    </div></aside></div>`;
}

export function live() {
  const s = G()?.sequencer, ph = document.querySelector('.page[data-page="lights"] .seq .playhead');
  if (!ph || !s) return;
  const step = app.lights?.step ?? -1;
  ph.style.display = s.on && step >= 0 ? '' : 'none';
  ph.style.setProperty('--at', step);
}

const tracksOf = () => G().sequencer.tracks;
const save = (i, patch) => send('light_track', { index: i, track: { ...tracksOf()[i], ...patch } });
export const actions = {
  seqOn: el => send('light_seq', { fields: { on: el.checked } }),
  seqSteps: el => send('light_seq', { fields: { steps: Number(el.dataset.v) } }),
  seqRes: el => send('light_seq', { fields: { per_beat: Number(el.dataset.v) } }),
  trAdd: () => send('light_track', { track: { name: `Track ${tracksOf().length + 1}`, fixtures: selected(), action: 'flash', color: '', level: 1, steps: Array.from({ length: G().sequencer.steps }, (_, i) => (i % 4 === 0 ? 1 : 0)) } }),
  trName: el => save(Number(el.dataset.v), { name: el.value }),
  trAction: el => save(Number(el.dataset.t), { action: el.dataset.v }),
  trColor: el => save(Number(el.dataset.v), { color: el.value.toLowerCase() === '#ffffff' ? '' : el.value }),
  trAssign: el => { if (selected().length) save(Number(el.dataset.v), { fixtures: selected() }); },
  trDelete: el => send('light_track_delete', { index: Number(el.dataset.v) }),
  trPattern: el => {
    const steps = G().sequencer.steps, hits = PATTERNS[el.dataset.p];
    save(Number(el.dataset.v), { steps: Array.from({ length: steps }, (_, i) => (hits.includes(i % 16) ? 1 : 0)) });
  },
  step: el => {
    const t = tracksOf()[Number(el.dataset.v)], s = Number(el.dataset.s);
    el.classList.toggle('on');                                  // instant; the engine confirms
    send('light_step', { track: Number(el.dataset.v), step: s, on: !t.steps[s] });
  },
  tempoSrc: el => send('light_tempo', { source: el.dataset.v }),
  bpm: (el, e) => { if (e.type === 'change') send('light_tempo', { bpm: Number(el.value) }); },
};
