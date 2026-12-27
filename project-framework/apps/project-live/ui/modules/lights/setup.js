// Lights › Setup: everything you set up before the show, one section at a time.
import { app } from '/framework/core.js';
import { ic, prefs } from '/framework/kit.js';
import * as beat from './beat.js';
import * as cues from './cues.js';
import { send, ui } from './common.js';
import * as outputs from './outputs.js';
import * as patch from './patch.js';
import * as song from './song.js';

export const SECTIONS = {
  patch: ['Patch', 'grid', 'Fixtures, groups, fixture types', patch],
  outputs: ['Outputs', 'display', 'Art-Net, sACN, USB DMX, DMX monitor', outputs],
  cues: ['Cues', 'list', 'Cue lists, fades and chases', cues],
  beat: ['Sequencer', 'wave', 'Tempo and step patterns', beat],
  song: ['Song follow', 'music', 'Which cue each section calls', song],
};
let open = prefs.get('lights.setup', 'patch');
export const section = () => (SECTIONS[open] ? open : 'patch');

export function render() {
  const cur = section();
  return `<div class="setup">
    <nav class="setup-nav">${Object.entries(SECTIONS).map(([id, [title, icon, sub]]) => `<button type="button" class="nav-row ${id === cur ? 'sel' : ''}" data-act="lights.setupGo" data-v="${id}">
      ${ic(icon)}<span>${title}<small>${sub}</small></span></button>`).join('')}</nav>
    <div class="setup-body" data-key="setup-${cur}">${SECTIONS[cur][3].render()}</div></div>`;
}

export function live() {
  if (section() === 'beat') beat.live();
  if (section() === 'outputs') outputs.live();
}

export const actions = {
  setupGo: el => {
    open = el.dataset.v; prefs.set('lights.setup', open);
    send('light_monitor', { universe: open === 'outputs' ? ui.universe : null });   // DMX values only while someone looks
    app.render();
  },
};
