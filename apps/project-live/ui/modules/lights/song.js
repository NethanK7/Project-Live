// Lights › Song: which cue each part of a song calls, per song if you like, and how the music moves the lights.
import { app } from '/framework/core.js';
import { panel, prop, select, slider, toggle } from '/framework/kit.js';
import { G, send, throttle } from './common.js';

const KINDS = [['verse', 'Verse'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['other', 'Intro, outro, tag…']];

export function render() {
  const g = G(), cues = g.cuelists[0].cues.map(c => [c.name, c.name]), live = app.song(app.S.live.song), over = (live && g.song_map[live.id]) || {};
  return `<div class="split two">
    <div class="main-scroll"><div class="page-head"><h1>Follow the song</h1><span class="sub">The lights change with the slides</span><span class="grow"></span>
      ${toggle('lights.follow', g.follow, 'Follow the song')}<span class="muted small">${g.follow ? 'On' : 'Off'}</span></div>
      ${panel(`Every song · cues from “${g.cuelists[0].name}”`, KINDS.map(([k, n]) => prop(n, select('lights.map', [['', '— no change'], ...cues], g.map[k] || '', `data-v="${k}"`))).join(''))}
      ${live ? panel(`This song · ${live.title}`, KINDS.map(([k, n]) => prop(n, select('lights.songMap', [['', `Every-song cue (${g.map[k] || 'none'})`], ...cues], over[k] || '', `data-v="${k}"`))).join(''))
        : '<p class="hint">Put a song on Program to give it its own cues.</p>'}
      <p class="hint">When the slide on Program moves into a new section, its cue fades in. Going into a chorus also hits the lights.</p></div>
    <aside class="side right"><div class="scroll">
      ${panel('Music', `<div class="prop">${slider('lights.reactive', Math.round(g.reactive * 100), { label: 'Breathe' })}</div>
        <p class="hint pad">How much the brightness moves with the band while listening. Hits (drums, strums) flash the lights, never more than 3 times a second.</p>`)}
      ${panel('Timing', `<div class="prop">${slider('lights.fade', Math.round(g.fade * 10), { min: 0, max: 100, label: 'Fade', unit: '', show: g.fade.toFixed(1) + ' s' })}</div>
        <p class="hint pad">How long a cue takes to arrive unless the cue says otherwise.</p>`)}
    </div></aside></div>`;
}

export const actions = {
  follow: el => send('light_set', { key: 'follow', value: el.checked }),
  map: el => send('light_set', { key: 'map', value: { kind: el.dataset.v, look: el.value } }),
  songMap: el => send('light_set', { key: 'song_map', value: { song: app.S.live.song, kind: el.dataset.v, look: el.value || null } }),
  reactive: (el, e) => { const go = () => send('light_set', { key: 'reactive', value: el.value / 100 }); if (e.type === 'input') throttle(go); else go(); },
  fade: (el, e) => { el.parentElement.querySelector('output').textContent = (el.value / 10).toFixed(1) + ' s'; if (e.type === 'change') send('light_set', { key: 'fade', value: el.value / 10 }); },
};
