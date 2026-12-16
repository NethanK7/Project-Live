// Lights › the look editor and the fixture patch sheets.
import { app, ask, dialog } from '../../app/core.js';
import { esc, ic } from '../../app/kit.js';

export const FX_LABEL = { static: 'Static', chase: 'Chase', wave: 'Wave', pulse: 'Pulse on the beat', rainbow: 'Rainbow', sparkle: 'Sparkle', strobe: 'Strobe (max 3/s)', circle: 'Circle (movers)' };
const TYPES = { rgb: ['RGB', 3], drgb: ['Dimmer + RGB', 4], rgbw: ['RGBW', 4], rgba: ['RGBA', 4], dimmer: ['Dimmer', 1], mover: ['Moving head', 6] };
const send = v => app.send({ type: 'light_set', ...v });

// ---- look editor --------------------------------------------------------------------------------
let lookDlg, editing = null, cols = [];
const lf = n => lookDlg.querySelector(`[name="${n}"]`);
function renderCols() {
  lookDlg.querySelector('[data-r="cols"]').innerHTML = cols.map((c, i) => `<input type="color" value="${c}" data-i="${i}" title="Right-click to remove">`).join('')
    + (cols.length < 8 ? `<button type="button" class="btn sm icon" data-r="add" aria-label="Add a colour">${ic('plus', 'sm')}</button>` : '');
}
export function openLook(name) {
  const g = app.S.lighting, l = g.looks.find(x => x.name === name);
  editing = l ? l.name : null;
  lookDlg.querySelector('[data-r="title"]').textContent = l ? 'Edit look' : 'New look';
  lf('name').value = l?.name || '';
  cols = [...(l?.colors || ['#1e56ff', '#19c3ff'])]; renderCols();
  lf('level').value = Math.round((l?.level ?? 1) * 100);
  lf('fx').innerHTML = g.fx_list.map(f => `<option value="${f}" ${(l?.fx || 'static') === f ? 'selected' : ''}>${FX_LABEL[f] || f}</option>`).join('');
  lf('speed').value = String(l?.speed ?? 1);
  lf('pan').value = Math.round((l?.pos?.[0] ?? 0.5) * 100); lf('tilt').value = Math.round((l?.pos?.[1] ?? 0.5) * 100);
  lookDlg.querySelector('[data-r="delete"]').hidden = !l;
  lookDlg.returnValue = '';
  lookDlg.showModal();
}

// ---- patch -------------------------------------------------------------------------------------------
let patchDlg, groups = [];
function renderPatch() {
  patchDlg.querySelector('tbody').innerHTML = groups.map((x, i) => `<tr data-i="${i}">
    <td><input class="field" data-f="name" value="${esc(x.name)}" maxlength="24" aria-label="Name"></td>
    <td><select class="field" data-f="type" aria-label="Type">${Object.entries(TYPES).map(([v, [n, ch]]) => `<option value="${v}" ${x.type === v ? 'selected' : ''}>${n} (${ch})</option>`).join('')}</select></td>
    <td><input class="field" data-f="count" type="number" min="1" max="128" value="${x.count}" aria-label="Count"></td>
    <td><input class="field" data-f="universe" type="number" min="0" max="15" value="${x.universe}" aria-label="Universe"></td>
    <td><input class="field" data-f="start" type="number" min="1" max="512" value="${x.start}" aria-label="Address"></td>
    <td>${groups.length > 1 ? `<button type="button" class="btn sm icon ghost" data-del="${i}" title="Remove" aria-label="Remove">${ic('trash', 'sm')}</button>` : ''}</td></tr>`).join('');
}
export function openPatch() { groups = app.S.lighting.groups.map(x => ({ ...x })); renderPatch(); patchDlg.returnValue = ''; patchDlg.showModal(); }

export function initEditors() {
  lookDlg = dialog(`<form method="dialog" class="sheet">
    <header><h2 data-r="title">New look</h2><p>Colours are spread across the fixtures. Effects run in beats of the tempo the AI hears.</p></header>
    <div class="body form">
      <label class="span3">Name<input class="field" name="name" required autocomplete="off" maxlength="32"></label>
      <div class="span3 lab">Colours<div class="look-cols" data-r="cols"></div></div>
      <label class="span3">Brightness<input type="range" name="level" min="0" max="100"></label>
      <label>Effect<select class="field" name="fx"></select></label>
      <label class="span2">Speed<select class="field" name="speed"><option value="0.25">Every 4 beats</option><option value="0.5">Every 2 beats</option><option value="1">Every beat</option><option value="2">Twice a beat</option></select></label>
      <label>Pan (movers)<input type="range" name="pan" min="0" max="100"></label>
      <label class="span2">Tilt (movers)<input type="range" name="tilt" min="0" max="100"></label>
    </div>
    <footer><button type="button" class="btn ghost danger" data-r="delete">Delete</button><span class="grow"></span>
      <button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></footer></form>`);
  const colBox = lookDlg.querySelector('[data-r="cols"]');
  colBox.addEventListener('input', e => { if (e.target.dataset.i) cols[Number(e.target.dataset.i)] = e.target.value; });
  colBox.addEventListener('contextmenu', e => { if (e.target.dataset.i && cols.length > 1) { e.preventDefault(); cols.splice(Number(e.target.dataset.i), 1); renderCols(); } });
  colBox.addEventListener('click', e => { if (e.target.closest('[data-r="add"]')) { cols.push(cols.at(-1) || '#ffffff'); renderCols(); } });
  lookDlg.querySelector('[data-r="delete"]').onclick = async () => {
    if (await ask({ title: `Delete “${editing}”?`, message: 'Sections that used it switch to the first look.', ok: 'Delete', danger: true, input: false })) {
      send({ key: 'look_delete', value: editing }); lookDlg.close();
    }
  };
  lookDlg.addEventListener('close', () => {
    if (lookDlg.returnValue !== 'save' || !lf('name').value.trim()) return;
    send({ key: 'look_save', value: { was: editing, name: lf('name').value.trim(), colors: cols, level: lf('level').value / 100,
      fx: lf('fx').value, speed: Number(lf('speed').value), pos: [lf('pan').value / 100, lf('tilt').value / 100] } });
  });

  patchDlg = dialog(`<form method="dialog" class="sheet wide">
    <header><h2>Fixture patch</h2><p>Each group is a run of identical fixtures. Universe is added to the output's universe.</p></header>
    <div class="body"><table class="patch"><thead><tr><th>Name</th><th>Type</th><th>Count</th><th>Universe</th><th>Address</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn sm" type="button" data-r="add">${ic('plus', 'sm')}Add group</button></div>
    <footer><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></footer></form>`);
  const body = patchDlg.querySelector('tbody');
  body.addEventListener('change', e => {
    const f = e.target.dataset.f, i = Number(e.target.closest('[data-i]').dataset.i);
    groups[i][f] = ['count', 'universe', 'start'].includes(f) ? Number(e.target.value) : e.target.value;
  });
  body.addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (d) { groups.splice(Number(d.dataset.del), 1); renderPatch(); } });
  patchDlg.querySelector('[data-r="add"]').onclick = () => {
    const last = groups.at(-1);
    groups.push({ name: `Group ${groups.length + 1}`, type: 'rgb', count: 4, universe: last?.universe || 0, start: last ? last.start + last.count * TYPES[last.type][1] : 1 });
    renderPatch();
  };
  patchDlg.addEventListener('close', () => { if (patchDlg.returnValue === 'save') send({ key: 'groups', value: groups }); });
}
