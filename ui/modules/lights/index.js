// Lights: the lighting console page (stage view, looks, levels, section map, DMX output) and a
// quick Lights tab in the Lyrics inspector. The engine side is core/modules/lights.py.
import { app } from '../../app/core.js';
import { $$, esc, groupColor, ic, panel, prop, seg, select, slider, toggle } from '../../app/kit.js';
import { FX_LABEL, initEditors, openLook, openPatch } from './editors.js';

const set = (key, value) => app.send({ type: 'light_set', key, value });
const KINDS = [['verse', 'Verse'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['other', 'Other']];
const lookBg = l => l.level === 0 ? '#000' : l.colors.length > 1 ? `linear-gradient(135deg, ${l.colors.join(', ')})` : l.colors[0];

function looks(big = false) {
  const g = app.S.lighting;
  return `<div class="looks ${big ? 'big' : ''}">${g.looks.map(l => `<button type="button" class="look ${g.look === l.name ? 'sel' : ''}" data-act="lights.look" data-v="${esc(l.name)}" style="background:${lookBg(l)}">
      ${l.fx && l.fx !== 'static' ? `<span class="fx">${esc((FX_LABEL[l.fx] || l.fx).split(' ')[0])}</span>` : ''}
      <span class="edit" data-act="lights.edit" data-v="${esc(l.name)}" title="Edit look">Edit</span>${esc(l.name)}</button>`).join('')}
    <button type="button" class="look add" data-act="lights.newLook">${ic('plus', 'sm')}New look</button></div>`;
}

function liveButtons(size = '') {
  const g = app.S.lighting;
  return `<button type="button" class="btn ${size} ${g.blackout ? 'red' : ''}" data-act="lights.blackout" title="All lights off now">${g.blackout ? 'Blackout on' : 'Blackout'}</button>
    <button type="button" class="btn ${size}" data-act="lights.flash" title="Hit the lights (at most 3 a second)">Flash</button>`;
}

function settings() {
  const g = app.S.lighting, o = g.output, names = g.looks.map(l => [l.name, l.name]);
  const live = app.song(app.S.live.song), over = (live && g.song_map[live.id]) || {};
  return panel('Levels', `<div class="prop">${slider('lights.level', Math.round(g.master * 100), { label: 'Master', attrs: 'data-k="master"' })}</div>
      <div class="prop">${slider('lights.level', Math.round(g.reactive * 100), { label: 'Music', attrs: 'data-k="reactive"' })}</div>
      <div class="prop">${slider('lights.fade', Math.round(g.fade * 10), { label: 'Fade', unit: '', show: g.fade.toFixed(1) + ' s' })}</div>`
      + prop('Effects follow the tempo', toggle('lights.check', g.beat_sync, 'Beat sync', 'data-v="beat_sync"'), g.bpm ? `${Math.round(g.bpm)} BPM now` : 'From the tempo the AI hears'))
    + panel('Follow the song', prop('Change look per section', toggle('lights.check', g.follow, 'Follow sections', 'data-v="follow"'))
      + KINDS.map(([k, n]) => prop(n, select('lights.map', names, g.map[k], `data-v="${k}"`))).join(''))
    + (live ? panel(`This song · ${live.title}`, KINDS.map(([k, n]) => prop(n, select('lights.songMap', [['', `Default (${g.map[k]})`], ...names], over[k] ?? '', `data-v="${k}"`))).join('')) : '')
    + panel('DMX output', prop('Protocol', seg('lights.protocol', [['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN']], o.protocol, '', 'sm'))
      + prop('Address', `<input class="field" data-change="lights.output" data-k="host" value="${esc(o.host)}" spellcheck="false" aria-label="Address">`)
      + prop('Universe', `<input class="field narrow" type="number" min="0" max="32767" data-change="lights.output" data-k="universe" value="${o.universe}" aria-label="Universe">`)
      + (g.error ? `<p class="error">${esc(g.error)}</p>` : '')
      + prop('Fixtures', `<span class="muted">${g.groups.map(x => `${x.count}× ${esc(x.name)}`).join(' · ')}</span>`)
      + '<p class="hint">Test without lights: run QLC+ with an Art-Net input on this computer (address 127.0.0.1).</p>');
}

function stage() {
  const g = app.S.lighting, n = Math.min(g.fixtures, 48);
  const status = g.output.protocol === 'off' ? ['', 'Preview only'] : g.error ? ['warn', 'Output error'] : ['ok', `${g.output.protocol === 'artnet' ? 'Art-Net' : 'sACN'} live`];
  return `<div class="stage" data-keep="stage-${n}">
      <div class="truss"></div>${Array.from({ length: n }, (_, i) => `<div class="fixture" style="left:${4 + 92 * (i + 0.5) / n}%"><i class="beam"></i><i class="pool"></i><i class="head"></i></div>`).join('')}
    </div>
    <div class="stage-info"><span class="pill ${status[0]}">${status[1]}</span><span>${g.groups.map(x => `${x.count}× ${esc(x.name)}`).join(' · ')}${g.fixtures > n ? ` · showing ${n} of ${g.fixtures}` : ''}</span>
      <span class="grow"></span><b>${esc(g.look)}${g.fx !== 'static' ? ' · ' + esc(g.fx) : ''}${g.bpm ? ` · ${Math.round(g.bpm)} BPM` : ''}</b></div>`;
}

// light colours, 10 a second: hue at full brightness, brightness as opacity
function live() {
  const rgb = app.RGB.length ? app.RGB : app.S?.lighting?.rgb || [];
  $$('.page[data-page="lights"] .fixture, .page[data-page="lyrics"] .rig i').forEach((f, i) => {
    const c = rgb[i] || [0, 0, 0], m = Math.max(...c) || 1;
    f.style.setProperty('--c', `rgb(${c.map(v => Math.round(v / m * 255)).join(',')})`);
    f.style.setProperty('--o', (Math.max(...c) / 255).toFixed(3));
  });
}

export default {
  id: 'lights', title: 'Lights', icon: 'bulb', order: 2, page: true,
  css: '/ui/modules/lights/lights.css',
  about: 'A lighting console: looks, effects, fixture groups and Art-Net / sACN output.',
  render: () => app.S.lighting ? `<div class="split two">
      <div class="main-scroll">${stage()}
        <div class="big-ctl">${liveButtons('big')}<button type="button" class="btn big" data-act="lights.newLook">${ic('plus', 'sm')}Look</button><button type="button" class="btn big" data-act="lights.patch">Patch…</button></div>
        ${panel('Looks', looks(true), '<span class="hint">Hover a look and click Edit to change it</span>')}</div>
      <aside class="side right"><div class="scroll">${settings()}</div></aside></div>` : '<div class="empty"><h2>Lighting is not available</h2></div>',
  live,
  slots: {
    'lyrics.tabs': () => app.S.lighting && {
      id: 'lights', title: 'Lights',
      render: () => panel('Rig', `<div class="rig" data-keep="rig-${Math.min(app.S.lighting.fixtures, 48)}">${Array.from({ length: Math.min(app.S.lighting.fixtures, 48) }, () => '<i></i>').join('')}</div>
        <div class="row-acts panel-foot">${liveButtons('sm')}<button type="button" class="btn sm ghost" data-act="shell.page" data-v="lights">Open Lights</button></div>`) + panel('Looks', looks()),
    },
  },
  actions: {
    look: (el, e) => { if (!e.target.closest('.edit')) app.send({ type: 'light_look', name: el.dataset.v }); },
    edit: (el, e) => { e.stopPropagation(); openLook(el.dataset.v); },
    newLook: () => openLook(null),
    patch: openPatch,
    blackout: () => set('blackout', !app.S.lighting.blackout),
    flash: () => set('flash', true),
    level: el => set(el.dataset.k, el.value / 100),                   // the engine saves once the slider rests
    fade: (el, e) => { el.parentElement.querySelector('output').textContent = (el.value / 10).toFixed(1) + ' s'; if (e.type === 'change') set('fade', el.value / 10); },
    check: el => set(el.dataset.v, el.checked),
    map: el => set('map', { kind: el.dataset.v, look: el.value }),
    songMap: el => set('song_map', { song: app.S.live.song, kind: el.dataset.v, look: el.value || null }),
    protocol: el => set('output', { ...app.S.lighting.output, protocol: el.dataset.v }),
    output: el => set('output', { ...app.S.lighting.output, [el.dataset.k]: el.dataset.k === 'universe' ? Number(el.value) : el.value }),
  },
  palette: () => [
    { label: 'Blackout', run: () => set('blackout', !app.S.lighting.blackout) },
    { label: 'Flash', run: () => set('flash', true) },
    { label: 'New look…', run: () => openLook(null) },
    { label: 'Fixture patch…', run: openPatch },
    ...app.S.lighting.looks.map(l => ({ group: 'Looks', label: `Look: ${l.name}`, run: () => app.send({ type: 'light_look', name: l.name }) })),
  ],
  init() {
    initEditors();
    app.subscribe('lights', () => { if (app.page === 'lyrics') live(); });     // the rig in the Lyrics inspector
  },
};
