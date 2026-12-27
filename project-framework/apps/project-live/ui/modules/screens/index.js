// Screens: the audience and stage outputs, which display each goes to, and the stage display's content.
import { app } from '/framework/core.js';
import { esc, ic, panel, prefs, prop, select, toggle } from '/framework/kit.js';

const OUTS = [
  { id: 'audience', title: 'Audience', about: 'Lyrics, media and messages for the room', src: '/audience?monitor=1', icon: 'display' },
  { id: 'stage', title: 'Stage', about: 'Confidence monitor for the band', src: '/stage', icon: 'music' },
];
const hw = { displays: [], open: [] };          // from the desktop shell; empty in a browser

async function refresh() {
  const pl = app.pl;
  hw.displays = pl ? await pl.displays().catch(() => []) : [];
  hw.open = pl ? await pl.outputs().catch(() => []) : [];
  app.render();
}

async function toggleOutput(id) {
  const pl = app.pl;
  if (!pl) { window.open('/' + id, id, 'width=960,height=540'); return; }
  if ((await pl.outputs()).includes(id)) await pl.closeOutput(id);
  else { const d = prefs.get('display.' + id, null); await pl.openOutput(id, d ?? undefined); }
  setTimeout(refresh, 400);
}

function outputCard(o) {
  const on = hw.open.includes(o.id), saved = prefs.get('display.' + o.id, null);
  const choices = [['', 'Automatic'], ...hw.displays.map(d => [d.index, `${d.name} · ${d.width}×${d.height}${d.primary ? ' (this screen, window)' : ' (fullscreen)'}`])];
  return `<article class="out ${on ? 'on' : ''}">
    <div class="screen" data-keep="${o.id}"><iframe src="${o.src}" title="${o.title}" tabindex="-1"></iframe><span class="tag ${on ? 'pgm' : ''}">${on ? 'LIVE' : app.pl ? 'CLOSED' : 'PREVIEW'}</span></div>
    <header>${ic(o.icon)}<div><h3>${o.title}</h3><p>${o.about}</p></div>
      <button type="button" class="btn ${on ? '' : 'primary'}" data-act="screens.toggle" data-v="${o.id}">${on ? 'Close' : 'Open'}</button></header>
    ${app.pl ? select('screens.display', choices, saved ?? '', `data-v="${o.id}" aria-label="Display for ${o.title}"`) : ''}
  </article>`;
}

function displayMap() {
  if (!hw.displays.length) return `<p class="hint">${app.pl ? 'No displays found.' : 'Outputs open as browser windows here. In the desktop app you pick a display for each.'}</p>`;
  const maxW = Math.max(...hw.displays.map(d => d.width));
  return `<div class="disp-map">${hw.displays.map(d => {
    const outs = OUTS.filter(o => prefs.get('display.' + o.id, null) === d.index).map(o => `<span class="pill ${hw.open.includes(o.id) ? 'pgm' : ''}">${o.title}</span>`).join('');
    return `<div class="disp ${d.primary ? 'main' : ''}" style="width:${Math.round(70 + 170 * d.width / maxW)}px;aspect-ratio:${d.width}/${d.height}">
      <b>${esc(d.name)}</b><small>${d.width}×${d.height}${d.primary ? ' · this Mac' : ''}</small><div>${outs}</div></div>`;
  }).join('')}</div>`;
}

function stageDisplay() {
  const S = app.S;
  return panel('Stage display', [['next', 'Next slide'], ['clock', 'Clock'], ['section', 'Section name'], ['ai', 'AI status']]
    .map(([k, n]) => prop(n, toggle('screens.stage', S.stage[k], n, `data-v="${k}"`))).join('')
    + prop('Timer', select('screens.stageTimer', [['', 'None'], ...S.timers.map(t => [t.id, t.name])], S.stage.timer ?? '')));
}

export default {
  id: 'screens', title: 'Screens', icon: 'display', order: 6, page: true,
  css: '/ui/modules/screens/screens.css',
  about: 'Audience and stage outputs and the displays they go to.',
  render: () => `<div class="split two">
    <div class="main-scroll"><div class="page-head"><h1>Screens</h1><span class="sub">Live views of every output</span></div>
      <div class="outs">${OUTS.map(outputCard).join('')}</div>
      ${panel('Displays', displayMap())}</div>
    <aside class="side right"><div class="scroll">${stageDisplay()}</div></aside></div>`,
  actions: {
    toggle: el => toggleOutput(el.dataset.v),
    display: el => { prefs.set('display.' + el.dataset.v, el.value === '' ? null : Number(el.value)); app.render(); },
    stage: el => app.send({ type: 'stage', key: el.dataset.v, value: el.checked }),
    stageTimer: el => app.send({ type: 'stage', key: 'timer', value: el.value || null }),
  },
  palette: () => OUTS.map(o => ({ label: `Open or close the ${o.title.toLowerCase()} screen`, run: () => toggleOutput(o.id) })),
  init() { app.subscribe('page', id => { if (id === 'screens') refresh(); }); if (app.page === 'screens') refresh(); },
};
