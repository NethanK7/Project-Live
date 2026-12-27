// Sound: audio inputs (microphones, interfaces, demo files) with live meters. Other modules add
// panels below the inputs through the 'sound.panels' slot (the drone pad does).
import { app, pickFiles } from '/framework/core.js';
import { $, $$, base, esc, ic, panel } from '/framework/kit.js';

const send = c => app.send(c);
const keyOf = S => S.input.source === 'file' ? `file:${S.input.path}` : `mic:${S.input.device}`;
const level = () => { const LV = app.LV; return LV.mode && LV.mode !== 'idle' && LV.level_db != null ? Math.max(0, Math.min(100, (LV.level_db + 60) / 60 * 100)) : 0; };

function tile(S, key, kind, icon, name, extra = '') {
  const cur = keyOf(S) === key, busy = cur && S.audio.mode !== 'idle';
  return `<article class="input ${cur ? 'sel' : ''} ${busy ? 'busy' : ''}" data-key="${esc(key)}" data-act="sound.select" data-v="${esc(key)}" tabindex="0" role="button" aria-label="${esc(kind)} ${esc(name)}">
    <header>${ic(icon, 'sm')}<span>${esc(kind)}</span><b>${cur ? (busy ? (S.audio.mode === 'record' ? 'REC' : 'LISTENING') : 'ACTIVE') : ''}</b></header>
    <h3 title="${esc(name)}">${esc(name)}</h3>${extra}
    <div class="meter" data-keep="m" data-meter="${esc(key)}"><i></i></div>
  </article>`;
}

function render() {
  const S = app.S, busy = S.audio.mode !== 'idle';
  const chans = d => d.channels < 2 || keyOf(S) !== `mic:${d.id}` ? '' : `<select class="field sm" data-change="sound.channel" ${busy ? 'disabled' : ''} title="Which input of this interface to listen to, e.g. the lead vocal from the desk">
      <option value="">Mix of all ${d.channels} inputs</option>${Array.from({ length: d.channels }, (_, c) => `<option value="${c}" ${S.input.channel === c ? 'selected' : ''}>Input ${c + 1} only</option>`).join('')}</select>`;
  const tiles = S.devices.map(d => tile(S, `mic:${d.id}`, d.channels > 2 ? `${d.channels} inputs` : 'Audio in', 'mic', d.name, chans(d))).join('')
    + S.files.map(f => tile(S, `file:${f}`, 'Audio file', 'file', base(f),
      `<button type="button" class="btn xs ghost icon rm" data-act="sound.remove" data-v="${esc(f)}" title="Remove" aria-label="Remove">${ic('x', 'sm')}</button>`)).join('')
    + `<button type="button" class="input add" data-act="sound.addFile">${ic('plus')}<span>Audio file</span><small>Demo without a band</small></button>`;
  const cur = S.input.source === 'file' ? base(S.input.path) : S.input.name || 'No input';
  return `<div class="split two">
    <div class="main-scroll">
      <div class="page-head"><h1>Sound</h1><span class="sub">${busy ? 'In use: stop listening to change the input' : 'Click an input to use it for listening and the meters'}</span>
        <span class="grow"></span><button type="button" class="btn sm" data-act="sound.refresh" ${busy ? 'disabled' : ''}>${ic('reset', 'sm')}Rescan devices</button></div>
      <div class="inputs">${tiles}</div>
      ${app.slot('sound.panels').join('')}
    </div>
    <aside class="side right"><div class="scroll">
      ${panel('Input level', `<div class="big-level"><div class="vu" data-keep="vu"><i></i></div><div><b data-keep="db" id="sndDb">– dB</b><span>${esc(cur)}</span>
        <small>${S.input.channel != null ? `Input ${S.input.channel + 1} only` : ''}</small></div></div>`)}
      ${panel('Tips', `<ul class="tips"><li>Give Project Live the lead vocal from the desk, not a room mic: the words are what it follows.</li>
        <li>Aim for the meter to sit in the green while the band plays, and never hit red.</li>
        <li>No band? Add an audio file and press Listen to rehearse the show.</li></ul>`)}
    </div></aside></div>`;
}

function live() {
  const LV = app.LV, on = LV.mode && LV.mode !== 'idle', v = level();
  for (const m of $$('.page[data-page="sound"] [data-meter]')) {
    const mine = on && m.dataset.meter === LV.input;
    m.firstElementChild.style.width = 100 - (mine ? v : 0) + '%';
    m.closest('.input')?.classList.toggle('clip', mine && !!LV.clip);
  }
  const vu = $('.page[data-page="sound"] .vu i');
  if (vu) vu.style.height = 100 - v + '%';
  const db = $('#sndDb');
  if (db) db.textContent = on && LV.level_db != null ? `${Math.round(LV.level_db)} dB` : '– dB';
}

export default {
  id: 'sound', title: 'Sound', icon: 'wave', order: 3, page: true,
  css: '/ui/modules/sound/sound.css',
  about: 'Audio inputs and their meters.',
  render, live,
  actions: {
    select: (el, e) => {
      if (e.target.closest('select, [data-act="sound.remove"]')) return;
      const key = el.dataset.v;
      send(key.startsWith('file:') ? { type: 'input_select', source: 'file', path: key.slice(5) } : { type: 'input_select', source: 'mic', device: Number(key.slice(4)) });
    },
    channel: el => send({ type: 'input_select', source: 'mic', device: app.S.input.device, channel: el.value === '' ? null : Number(el.value) }),
    remove: (el, e) => { e.stopPropagation(); send({ type: 'input_remove', path: el.dataset.v }); },
    addFile: async () => { const p = await pickFiles('audio'); if (p[0]) send({ type: 'input_add', path: p[0] }); },
    refresh: () => send({ type: 'devices_refresh' }),
  },
  palette: () => [{ label: 'Rescan audio devices', run: () => send({ type: 'devices_refresh' }) }],
};
