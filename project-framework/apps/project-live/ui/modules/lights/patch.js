// Lights › Patch: which fixtures exist, their type, universe and address; groups; fixture types.
import { app, ask, dialog } from '/framework/core.js';
import { esc, ic, panel, prop, select } from '/framework/kit.js';
import { G, footprint, hue, profiles, selected, send, ui } from './common.js';

const add = { profile: 'rgb', count: 4, universe: 1, address: '', name: '' };

function fixtures(g) {
  const P = profiles(), clash = new Set(g.clashes);
  if (!g.fixtures.length) return '<div class="empty small"><h2>No fixtures</h2><p>Add your rig below: pick the type, how many, and where they start.</p></div>';
  return `<table class="patch"><thead><tr><th>#</th><th>Name</th><th>Type</th><th>Universe</th><th>Address</th><th>Ch</th><th title="Flip pan / tilt for fixtures hung the other way">Invert</th><th></th></tr></thead><tbody>
    ${g.fixtures.map(f => `<tr class="${clash.has(f.id) ? 'clash' : ''} ${ui.sel.has(f.id) ? 'sel' : ''}" data-key="f${f.id}">
      <td class="n">${f.id}</td>
      <td><input class="field" value="${esc(f.name)}" data-change="lights.fxName" data-v="${f.id}" aria-label="Name"></td>
      <td>${select('lights.fxProfile', Object.values(P).map(p => [p.id, p.name]), f.profile, `data-v="${f.id}" aria-label="Type"`)}</td>
      <td><input class="field num" type="number" min="1" max="64" value="${f.universe}" data-change="lights.fxUni" data-v="${f.id}" aria-label="Universe"></td>
      <td><input class="field num" type="number" min="1" max="512" value="${f.address}" data-change="lights.fxAddr" data-v="${f.id}" aria-label="Address"></td>
      <td class="muted">${f.address}–${f.address + footprint(f) - 1}</td>
      <td>${P[f.profile]?.kind === 'mover' || P[f.profile]?.channels.some(c => c.attr === 'pan') ? `<label class="chk"><input type="checkbox" ${f.invert_pan ? 'checked' : ''} data-change="lights.fxInv" data-v="${f.id}" data-k="invert_pan">P</label>
        <label class="chk"><input type="checkbox" ${f.invert_tilt ? 'checked' : ''} data-change="lights.fxInv" data-v="${f.id}" data-k="invert_tilt">T</label>` : ''}</td>
      <td><button type="button" class="btn xs ghost icon" data-act="lights.fxDelete" data-v="${f.id}" aria-label="Remove">${ic('trash', 'sm')}</button></td></tr>`).join('')}
  </tbody></table>${g.clashes.length ? `<p class="error">Fixtures ${g.clashes.join(', ')} share DMX channels: give them addresses that do not overlap.</p>` : ''}`;
}

// The first address in `universe` with `size` free channels (as the engine does), rolling on to the next universe.
function nextFree(g, universe, size) {
  for (let u = universe; u <= 64; u++) {
    const used = new Uint8Array(513);
    for (const f of g.fixtures.filter(x => x.universe === u)) used.fill(1, f.address, f.address + footprint(f));
    let run = 0;
    for (let a = 1; a <= 512; a++) { run = used[a] ? 0 : run + 1; if (run === size) return [u, a - size + 1]; }
  }
  return null;
}

function sheet(g) {
  const P = profiles(), rows = [['Fixture', 'Name', 'Type', 'Channels', 'Universe', 'Start', 'End']];
  for (const f of [...g.fixtures].sort((a, b) => a.universe - b.universe || a.address - b.address))
    rows.push([f.id, f.name, P[f.profile]?.name || f.profile, footprint(f), f.universe, f.address, f.address + footprint(f) - 1]);
  return rows.map(r => r.map(x => /[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x).join(',')).join('\n');
}

function addForm(g) {
  const P = profiles(), p = P[add.profile] || P.rgb, free = nextFree(g, add.universe || 1, p.channels.length);
  return `<div class="add-fx">
    <label>Type${select('lights.addProfile', Object.values(P).map(x => [x.id, x.name]), add.profile)}</label>
    <label>How many<input class="field num" type="number" min="1" max="128" value="${add.count}" data-change="lights.addField" data-k="count"></label>
    <label>Universe<input class="field num" type="number" min="1" max="64" value="${add.universe}" data-change="lights.addField" data-k="universe"></label>
    <label>Start address<input class="field num" type="number" min="1" max="512" value="${add.address}" placeholder="next free" data-change="lights.addField" data-k="address"></label>
    <label>Name<input class="field" value="${esc(add.name)}" placeholder="${esc(p.name.split(' (')[0])}" data-change="lights.addField" data-k="name"></label>
    <button type="button" class="btn primary" data-act="lights.addPatch">${ic('plus', 'sm')}Patch</button>
    <p class="hint wide"><b>Next free address: ${free ? `U${free[0]} / ${free[1]}` : 'none'}</b> · ${esc(p.name)}: ${p.channels.map(c => esc(g.attrs[c.attr] + (c.fine ? ' fine' : ''))).join(' · ')}.
      A fixture never straddles two universes: when one is full the rest start at address 1 of the next. Set the same DMX mode and start address on each fixture.</p>
  </div>`;
}

function universeMap(g) {
  const P = profiles(), cells = Array(513).fill(null), clash = new Set(g.clashes);
  for (const f of g.fixtures.filter(x => x.universe === ui.universe))
    for (let a = f.address; a < f.address + footprint(f) && a <= 512; a++) cells[a] = cells[a] ? 'clash' : f;
  const used = [...new Set(g.fixtures.map(f => f.universe))].sort((a, b) => a - b);
  const unis = [...new Set([...used, ui.universe])].sort((a, b) => a - b);
  return panel('Universe map', `<div class="row-acts pad"><span class="label-sm">Universe</span>
      <div class="seg sm">${unis.map(u => `<button type="button" data-act="lights.uni" data-v="${u}" class="${u === ui.universe ? 'sel' : ''}">${u}</button>`).join('')}</div>
      <span class="muted small">${cells.filter(Boolean).length} of 512 channels used</span></div>
    <div class="umap">${cells.slice(1).map((c, i) => c === 'clash' || (c && clash.has(c.id)) ? `<i class="x" title="${i + 1}: clash"></i>`
      : c ? `<i style="--c:${hue(c.profile)}" title="${i + 1}: ${esc(c.name)}">${c.address === i + 1 ? c.id : ''}</i>` : `<i title="${i + 1}"></i>`).join('')}</div>`);
}

function groups(g) {
  return panel('Groups', `${g.groups.map(gr => `<div class="prop"><div class="lab"><input class="field" value="${esc(gr.name)}" data-change="lights.grName" data-v="${esc(gr.id)}" aria-label="Group name"></div>
      <div class="ctl"><span class="muted small">${gr.fixtures.length}</span>
        <button type="button" class="btn xs" data-act="lights.grSet" data-v="${esc(gr.id)}" title="Make the group the fixtures selected on the Live tab" ${selected().length ? '' : 'disabled'}>= Selection</button>
        <button type="button" class="btn xs ghost icon" data-act="lights.grDelete" data-v="${esc(gr.id)}" aria-label="Delete group">${ic('trash', 'sm')}</button></div></div>`).join('') || '<p class="hint pad">No groups</p>'}`,
    `<button type="button" class="btn xs" data-act="lights.grNew" ${selected().length ? '' : 'disabled title="Select fixtures on the Live tab first"'}>${ic('plus', 'sm')}From selection</button>`);
}

function types(g) {
  return panel('Fixture types', `${g.profiles.map(p => `<div class="prop"><div class="lab"><span>${esc(p.name)}<small>${p.channels.length} channels · your type</small></span></div>
      <div class="ctl"><button type="button" class="btn xs" data-act="lights.typeEdit" data-v="${esc(p.id)}">Edit</button>
        <button type="button" class="btn xs ghost icon" data-act="lights.typeDelete" data-v="${esc(p.id)}" aria-label="Delete">${ic('trash', 'sm')}</button></div></div>`).join('')}
    <p class="hint pad">${g.builtin.length} built-in types. A real fixture's manual lists its channels for each DMX mode: make a type with the same channels in the same order.</p>`,
    `<button type="button" class="btn xs" data-act="lights.typeNew">${ic('plus', 'sm')}New type</button>`);
}

export const render = () => { const g = G(); return `<div class="split two">
    <div class="main-scroll"><div class="page-head"><h1>Patch</h1><span class="sub">${g.fixtures.length} fixtures in ${new Set(g.fixtures.map(f => f.universe)).size || 0} universe(s)</span></div>
      ${panel('Add fixtures', addForm(g))}${panel('Fixtures', fixtures(g), g.fixtures.length ? `<button type="button" class="btn xs" data-act="lights.sheetCopy">Copy patch sheet</button><button type="button" class="btn xs" data-act="lights.sheetCsv">Download CSV</button>` : '')}${universeMap(g)}</div>
    <aside class="side right"><div class="scroll">${groups(g)}${types(g)}</div></aside></div>`; };

// ---- the fixture type editor -----------------------------------------------------------------------
let typeDlg, editing = null, chans = [];
function renderChans() {
  const g = G();
  typeDlg.querySelector('tbody').innerHTML = chans.map((c, i) => `<tr data-i="${i}"><td class="n">${i + 1}</td>
    <td><select class="field" data-f="attr">${Object.entries(g.attrs).map(([a, n]) => `<option value="${a}" ${c.attr === a ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></td>
    <td>${['pan', 'tilt'].includes(c.attr) ? `<label class="chk"><input type="checkbox" data-f="fine" ${c.fine ? 'checked' : ''}>fine (16-bit)</label>` : ''}</td>
    <td><input class="field num" type="number" min="0" max="255" value="${c.default}" data-f="default" title="DMX value when nothing sets it"></td>
    <td><button type="button" class="btn xs ghost icon" data-rm="${i}" aria-label="Remove">${ic('x', 'sm')}</button></td></tr>`).join('');
  typeDlg.querySelector('[data-r="travel"]').hidden = !chans.some(c => c.attr === 'pan' || c.attr === 'tilt');
}
function openType(p) {
  editing = p?.id || null;
  chans = (p?.channels || [{ attr: 'dim', fine: false, default: 0 }, { attr: 'r', fine: false, default: 0 }, { attr: 'g', fine: false, default: 0 }, { attr: 'b', fine: false, default: 0 }]).map(c => ({ ...c }));
  typeDlg.querySelector('[name="name"]').value = p?.name || '';
  typeDlg.querySelector('[name="pan_deg"]').value = p?.pan_deg ?? 540;
  typeDlg.querySelector('[name="tilt_deg"]').value = p?.tilt_deg ?? 270;
  renderChans();
  typeDlg.returnValue = '';
  typeDlg.showModal();
}
export function initTypeEditor() {
  typeDlg = dialog(`<form method="dialog" class="sheet wide">
    <header><h2>Fixture type</h2><p>The channels in the order the fixture's manual lists them, for the DMX mode you set on it.</p></header>
    <div class="body"><label class="lab">Name<input class="field" name="name" required placeholder="e.g. Chauvet SlimPAR Pro H (7 ch)" autocomplete="off"></label>
      <table class="patch"><thead><tr><th>Ch</th><th>Controls</th><th></th><th>Default</th><th></th></tr></thead><tbody></tbody></table>
      <button type="button" class="btn sm" data-r="add">${ic('plus', 'sm')}Channel</button>
      <div class="travel" data-r="travel"><label class="lab">Pan travel (°)<input class="field num" type="number" min="90" max="720" name="pan_deg"></label>
        <label class="lab">Tilt travel (°)<input class="field num" type="number" min="90" max="360" name="tilt_deg"></label>
        <p class="hint">From the manual's specs (often 540° / 270°). Aiming and the 3D view stay exact with the real travel.</p></div></div>
    <footer><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></footer></form>`);
  const body = typeDlg.querySelector('tbody');
  body.addEventListener('change', e => {
    const i = Number(e.target.closest('[data-i]').dataset.i), f = e.target.dataset.f;
    chans[i][f] = f === 'fine' ? e.target.checked : f === 'default' ? Math.max(0, Math.min(255, Number(e.target.value) || 0)) : e.target.value;
    if (f === 'attr') renderChans();
  });
  body.addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) { chans.splice(Number(r.dataset.rm), 1); renderChans(); } });
  typeDlg.querySelector('[data-r="add"]').onclick = () => { chans.push({ attr: 'ch', fine: false, default: 0 }); renderChans(); };
  typeDlg.addEventListener('close', () => {
    if (typeDlg.returnValue === 'save') send('light_profile', { profile: { id: editing, name: typeDlg.querySelector('[name="name"]').value, channels: chans,
      pan_deg: Number(typeDlg.querySelector('[name="pan_deg"]').value) || 540, tilt_deg: Number(typeDlg.querySelector('[name="tilt_deg"]').value) || 270 } });
  });
}

const fx = (id, fields) => send('light_fixture', { id: Number(id), fields });
export const actions = {
  addProfile: el => { add.profile = el.value; app.render(); },
  addField: el => { add[el.dataset.k] = el.dataset.k === 'name' ? el.value : el.value === '' ? '' : Number(el.value); if (el.dataset.k === 'universe') { ui.universe = Number(el.value) || 1; app.render(); } },
  addPatch: () => { send('light_patch', { profile: add.profile, count: add.count, universe: add.universe, address: add.address || null, name: add.name || null }); ui.universe = add.universe; add.address = ''; add.name = ''; },
  fxName: el => fx(el.dataset.v, { name: el.value }),
  fxProfile: el => fx(el.dataset.v, { profile: el.value }),
  fxUni: el => fx(el.dataset.v, { universe: Number(el.value) }),
  fxAddr: el => fx(el.dataset.v, { address: Number(el.value) }),
  fxInv: el => fx(el.dataset.v, { [el.dataset.k]: el.checked }),
  fxDelete: async el => { if (await ask({ title: `Remove fixture ${el.dataset.v}?`, message: 'It is taken out of every cue, group and track.', ok: 'Remove', danger: true, input: false })) send('light_fixtures_delete', { ids: [Number(el.dataset.v)] }); },
  uni: el => { ui.universe = Number(el.dataset.v); app.render(); },
  grNew: async () => { const n = await ask({ title: 'New group', message: `${selected().length} fixtures selected.`, value: 'Group', ok: 'Create' }); if (n) send('light_group', { name: n, fixtures: selected() }); },
  grName: el => { const gr = G().groups.find(x => x.id === el.dataset.v); send('light_group', { id: gr.id, name: el.value, fixtures: gr.fixtures }); },
  grSet: el => { const gr = G().groups.find(x => x.id === el.dataset.v); send('light_group', { id: gr.id, name: gr.name, fixtures: selected() }); },
  grDelete: el => send('light_group_delete', { id: el.dataset.v }),
  typeNew: () => openType(null),
  typeEdit: el => openType(G().profiles.find(p => p.id === el.dataset.v)),
  typeDelete: el => send('light_profile_delete', { id: el.dataset.v }),
  sheetCopy: async el => { await navigator.clipboard?.writeText(sheet(G())).catch(() => {}); el.textContent = 'Copied'; setTimeout(() => app.render(), 1200); },
  sheetCsv: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([sheet(G())], { type: 'text/csv' }));
    a.download = 'patch-sheet.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};
