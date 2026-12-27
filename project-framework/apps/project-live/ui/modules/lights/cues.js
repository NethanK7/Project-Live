// Lights › Cues: the cue lists, their cues and timing.
import { app, ask } from '/framework/core.js';
import { esc, ic, panel, prop, toggle } from '/framework/kit.js';
import { G, openList, send, ui } from './common.js';

const num = (act, v, extra = '') => `<input class="field num" type="number" min="0" step="0.1" value="${v ?? ''}" data-change="lights.${act}" ${extra}>`;

export function render() {
  const g = G(), l = openList(), st = g.playing[l.id] || {};
  const lists = g.cuelists.map((x, i) => `<button type="button" class="nav-row ${x.id === l.id ? 'sel' : ''}" data-act="lights.openList" data-v="${esc(x.id)}">
      ${ic('list', 'sm')}<span>${esc(x.name)}</span><small>${x.cues.length}</small>${i === 0 ? '<span class="pill">Song</span>' : ''}</button>`).join('');
  const rows = l.cues.map((c, i) => `<tr class="${st.index === i ? 'live' : ''}" data-key="${esc(c.id)}">
      <td class="n">${i + 1}</td>
      <td><input class="field" value="${esc(c.name)}" data-change="lights.cueName" data-v="${esc(c.id)}" aria-label="Cue name"></td>
      <td>${num('cueTime', c.fade, `data-v="${esc(c.id)}" data-k="fade" placeholder="${g.fade}" title="Fade seconds (empty: the show default)"`)}</td>
      <td>${num('cueTime', c.delay || '', `data-v="${esc(c.id)}" data-k="delay" placeholder="0"`)}</td>
      <td>${num('cueTime', c.follow, `data-v="${esc(c.id)}" data-k="follow" placeholder="—" title="Go on by itself this many seconds after the fade (empty: wait for GO)"`)}</td>
      <td class="fxc">${c.fx.map(f => `<span class="pill">${esc(g.fx_types[f.type]?.split(' ')[0] || f.type)}</span>`).join('')}</td>
      <td class="acts">
        <button type="button" class="btn xs ${st.index === i ? 'on' : ''}" data-act="lights.cueGo" data-v="${esc(c.id)}">Go</button>
        <button type="button" class="btn xs" data-act="lights.cueUpdate" data-v="${esc(c.id)}" title="Merge the programmer into this cue">Update</button>
        <button type="button" class="btn xs ghost icon" data-act="lights.cueMove" data-v="${esc(c.id)}" data-to="${i - 1}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button>
        <button type="button" class="btn xs ghost icon" data-act="lights.cueMove" data-v="${esc(c.id)}" data-to="${i + 1}" ${i < l.cues.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button>
        <button type="button" class="btn xs ghost icon" data-act="lights.cueDelete" data-v="${esc(c.id)}" aria-label="Delete">${ic('trash', 'sm')}</button></td></tr>`).join('');
  return `<div class="split cues-split">
    <aside class="side left"><div class="scroll"><div class="list-nav">${lists}</div>
      <button type="button" class="btn sm wide" data-act="lights.listNew">${ic('plus', 'sm')}New cue list</button>
      <p class="hint">The first list is the one the song calls (see Song). Make others for walk-in, specials or chases.</p></div></aside>
    <div class="main-scroll">
      <div class="page-head"><h1>${esc(l.name)}</h1><span class="sub">${l.cues.length} cue${l.cues.length === 1 ? '' : 's'}</span><span class="grow"></span>
        <button type="button" class="btn sm" data-act="lights.listRename">Rename</button>
        ${g.cuelists[0].id !== l.id ? `<button type="button" class="btn sm ghost danger" data-act="lights.listDelete">Delete list</button>` : ''}
        <button type="button" class="btn sm primary" data-act="lights.recordHere">${ic('record', 'sm')}Record stage as new cue</button></div>
      ${l.cues.length ? `<table class="cues"><thead><tr><th>#</th><th>Name</th><th>Fade</th><th>Delay</th><th>Follow</th><th>Effects</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<div class="empty"><h2>No cues yet</h2><p>Set the stage on the Live tab, then press Record.</p></div>'}
    </div>
    <aside class="side right"><div class="scroll">
      ${panel('Playback', prop('Loop at the end', toggle('lights.listLoop', l.loop, 'Loop')) + prop('Chase on the beat', toggle('lights.chaseOn', l.chase.on, 'Chase'), 'Step to the next cue by itself')
        + prop('Every', `<div class="seg sm">${[1, 2, 4, 8, 16].map(b => `<button type="button" data-act="lights.chaseBeats" data-v="${b}" class="${l.chase.beats === b ? 'sel' : ''}">${b}</button>`).join('')}</div>`, 'beats'))}
      ${panel('How cues work', `<ul class="tips"><li><b>Record</b> stores everything on stage now (and the programmer’s effects) as one cue.</li>
        <li><b>Update</b> merges what is in the programmer into an existing cue.</li>
        <li><b>Fade</b> is how long the cue takes to arrive; <b>Delay</b> waits first; <b>Follow</b> goes on to the next cue by itself.</li>
        <li>Lists play at the same time: the brightest intensity wins, and colour and position come from the list that went last.</li></ul>`)}
    </div></aside></div>`;
}

const list = () => openList().id;
export const actions = {
  openList: el => { ui.list = el.dataset.v; app.render(); },
  listNew: async () => { const n = await ask({ title: 'New cue list', value: 'Specials', ok: 'Create' }); if (n) send('light_list_new', { name: n }); },
  listRename: async () => { const n = await ask({ title: 'Rename cue list', value: openList().name, ok: 'Save' }); if (n) send('light_list', { list: list(), fields: { name: n } }); },
  listDelete: async () => { if (await ask({ title: `Delete “${openList().name}”?`, message: 'Its cues are deleted too.', ok: 'Delete', danger: true, input: false })) { send('light_list_delete', { list: list() }); ui.list = null; } },
  listLoop: el => send('light_list', { list: list(), fields: { loop: el.checked } }),
  chaseOn: el => send('light_list', { list: list(), fields: { chase: { on: el.checked } } }),
  chaseBeats: el => send('light_list', { list: list(), fields: { chase: { beats: Number(el.dataset.v) } } }),
  recordHere: async () => { const n = await ask({ title: 'Record a cue', message: 'Stores what is on stage now.', value: `Cue ${openList().cues.length + 1}`, ok: 'Record' }); if (n !== null) send('light_record', { list: list(), name: n }); },
  cueName: el => send('light_cue', { list: list(), cue: el.dataset.v, fields: { name: el.value } }),
  cueTime: el => send('light_cue', { list: list(), cue: el.dataset.v, fields: { [el.dataset.k]: el.value === '' ? null : Number(el.value) } }),
  cueGo: el => send('light_go', { list: list(), cue: el.dataset.v }),
  cueUpdate: el => send('light_record', { list: list(), cue: el.dataset.v }),
  cueMove: el => send('light_cue_move', { list: list(), cue: el.dataset.v, to: Number(el.dataset.to) }),
  cueDelete: async el => { const c = openList().cues.find(x => x.id === el.dataset.v); if (await ask({ title: `Delete “${c?.name}”?`, ok: 'Delete', danger: true, input: false })) send('light_cue_delete', { list: list(), cue: el.dataset.v }); },
};
