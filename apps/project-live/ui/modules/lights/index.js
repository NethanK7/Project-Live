// Lights: a lighting console that plays with the band, on two tabs:
//   Show    the stage, the song's timeline with its stems, and whatever is selected      show.js
//           (stage.js the beam view · timeline.js the lanes · live.js the programmer)
//   Setup   patch, outputs, cues, sequencer, song follow                               setup.js
// The engine side is conductor/modules/lights/; DMX and audio analysis come from Project Framework's kits.
import { app } from '/framework/core.js';
import { esc, panel } from '/framework/kit.js';
import * as beat from './beat.js';
import { G, send, setTab, ui } from './common.js';
import * as cues from './cues.js';
import * as live from './live.js';
import * as outputs from './outputs.js';
import * as patch from './patch.js';
import * as setup from './setup.js';
import * as show from './show.js';
import * as song from './song.js';
import * as stage from './stage.js';
import * as timeline from './timeline.js';

const TABS = { show: ['Show', show], setup: ['Setup', setup] };

function render() {
  if (!G()) return '<div class="empty"><h2>Lighting is not available</h2></div>';
  const tab = TABS[ui.tab] ? ui.tab : 'show';
  return `<div class="lt">
    <nav class="tabs lt-tabs" role="tablist">${Object.entries(TABS).map(([id, [title]]) =>
      `<button type="button" role="tab" data-act="lights.tab" data-v="${id}" class="${id === tab ? 'sel' : ''}" aria-selected="${id === tab}">${title}</button>`).join('')}
      <span class="grow"></span>${G().blackout ? '<span class="pill pgm">Blackout</span>' : ''}<span class="pill">${Math.round(G().bpm)} BPM</span></nav>
    <div class="lt-body" data-key="tab-${tab}">${TABS[tab][1].render()}</div></div>`;
}

function liveUpdate() {
  if (ui.tab === 'setup') return setup.live();
  show.live();
  timeline.live();
}

function changeTab(id) {
  send('light_monitor', { universe: id === 'setup' && setup.section() === 'outputs' ? ui.universe : null });   // DMX values only while someone looks
  setTab(id);
}

// The Lights tab in the Lyrics inspector: the song's cues, blackout and flash, without leaving the slides.
function quickTab() {
  const g = G();
  if (!g) return null;
  const main = g.cuelists[0], cur = g.playing[main.id]?.index;
  return {
    id: 'lights', title: 'Lights',
    render: () => panel('Rig', `<div class="rig" data-keep="rig-${g.fixtures.length}">${g.fixtures.slice(0, 64).map(f => `<i data-f="${f.id}"></i>`).join('')}</div>
        <div class="row-acts panel-foot"><button type="button" class="btn sm ${g.blackout ? 'red' : ''}" data-act="lights.blackout">${g.blackout ? 'Blackout on' : 'Blackout'}</button>
          <button type="button" class="btn sm" data-act="lights.flash">Flash</button><button type="button" class="btn sm" data-act="lights.go" data-v="${esc(main.id)}">GO</button>
          <span class="grow"></span><button type="button" class="btn sm ghost" data-act="shell.page" data-v="lights">Open Lights</button></div>`)
      + panel(main.name, `<div class="cue-grid">${main.cues.map((c, i) => {
        const cols = g.looks[i]?.colors || ['#000000'];
        return `<button type="button" class="cue-btn ${i === cur ? 'sel' : ''}" data-act="lights.goCue" data-v="${esc(c.id)}" style="--a:${cols[0]};--b:${cols.at(-1)}">${esc(c.name)}</button>`;
      }).join('') || '<p class="hint pad">No cues yet</p>'}</div>`),
  };
}

export default {
  id: 'lights', title: 'Lights', icon: 'bulb', order: 2, page: true,
  css: '/ui/modules/lights/lights.css',
  about: 'A lighting console: fixtures, cues, effects, a beat sequencer, and Art-Net / sACN / USB DMX output.',
  render,
  live: liveUpdate,
  slots: { 'lyrics.tabs': quickTab },
  actions: {
    tab: el => changeTab(el.dataset.v),
    goCue: el => send('light_go', { list: G().cuelists[0].id, cue: el.dataset.v }),
    ...show.actions, ...stage.actions, ...timeline.actions, ...live.actions, ...setup.actions,
    ...cues.actions, ...beat.actions, ...patch.actions, ...outputs.actions, ...song.actions,
  },
  keys: {
    't': ['Tap tempo', () => send('light_tap')],
    'g': ['Lights: GO on the song’s cue list', () => send('light_go', { list: G().cuelists[0].id })],
    'Tab': ['Lights: switch Arrangement / Session', () => { if (ui.tab !== 'setup') show.toggleView(); }],
  },
  palette: () => {
    const g = G();
    if (!g) return [];
    return [
      { label: 'Lights: GO', hint: 'G', run: () => send('light_go', { list: g.cuelists[0].id }) },
      { label: g.blackout ? 'Lights: blackout off' : 'Lights: blackout', run: () => send('light_set', { key: 'blackout', value: !g.blackout }) },
      { label: 'Lights: flash', run: () => send('light_set', { key: 'flash', value: true }) },
      { label: 'Lights: tap tempo', hint: 'T', run: () => send('light_tap') },
      { label: 'Lights: clear the programmer', run: () => send('light_clear') },
      { group: 'Lights', label: 'Lights › Show', run: () => { app.setPage('lights'); changeTab('show'); } },
      ...Object.entries(setup.SECTIONS).map(([id, [title]]) => ({ group: 'Lights', label: `Lights › Setup › ${title}`, run: () => { app.setPage('lights'); changeTab('setup'); setup.actions.setupGo({ dataset: { v: id } }); } })),
      ...g.cuelists.flatMap(l => l.cues.map(c => ({ group: 'Cues', label: c.name, sub: l.name, run: () => send('light_go', { list: l.id, cue: c.id }) }))),
    ];
  },
  init() {
    live.initPointer();
    timeline.initTimelinePointer();
    stage.initArrange();
    patch.initTypeEditor();
    app.subscribe('lights', () => { if (app.page === 'lyrics') live.live(); });       // the rig in the Lyrics inspector
    const monitor = () => send('light_monitor', { universe: app.page === 'lights' && ui.tab === 'setup' && setup.section() === 'outputs' ? ui.universe : null });
    app.subscribe('page', monitor);
    app.subscribe('conn', ok => { if (ok) monitor(); });     // also when the window opens straight onto Outputs
  },
};
