'use strict';
// Part of the operator window (see main.js for the load order).

// ---- command palette (⌘K) ------------------------------------------------------------
const setTab = t => { tab = t; store.set('tab', t); renderInspector(); };
function paletteItems() {
  const acts = [
    ['Take Preview to Program', '↵', () => send({ type: 'take' })],
    ['Next slide', '→', () => send({ type: 'step', delta: 1 })],
    ['Previous slide', '←', () => send({ type: 'step', delta: -1 })],
    [S?.audio.mode === 'listen' ? 'Stop listening' : 'Start listening', '⌘L', toggleListen],
    ['Slides: Manual', '', () => send({ type: 'mode', value: 'manual' })],
    ['Slides: Assist', '', () => send({ type: 'mode', value: 'assist' })],
    ['Slides: Auto', '', () => send({ type: 'mode', value: 'auto' })],
    ['Clear all layers', '⇧Esc', () => send({ type: 'clear', layer: 'all' })],
    ['Fade to black', 'B', () => send({ type: 'black' })],
    ['Toggle logo', 'L', () => send({ type: 'prop', key: 'logo', value: !S.props.logo })],
    ['Toggle drone pad', 'P', togglePad],
    ['Toggle Auto Pad', '⇧P', toggleAutoPad],
    ['New song', '⌘N', () => openSongEditor(null)],
    ['Import songs…', '', () => doAction('import')],
    ['Add media…', '', () => doAction('addmedia')],
    ['Show all media', '', () => doAction('mediaview')],
    ['Screens…', '', showScreensPopover],
    ['Settings', '⌘,', () => openSettings()],
    ...['Show', 'Messages', 'Lights', 'Pad', 'AI'].map((t, i) => [`Inspector: ${t}`, `⌘${i + 1}`, () => setTab(t.toLowerCase())]),
  ].map(([label, key, run]) => ({ group: 'Actions', label, key, run }));
  const songs = L.songs.map(s => ({ group: 'Songs', label: s.title, key: s.key || '', sub: s.artist || '', run: () => selectSong(s.id) }));
  const pls = L.playlists.lists.map(p => ({ group: 'Playlists', label: p.name, key: '', run: () => send({ type: 'playlist_activate', id: p.id }) }));
  const pads = PAD_KEYS.map(k => ({ group: 'Drone Pad', label: `Pad key: ${k}`, key: pad.key === k ? 'Active' : '', run: () => { if (!pad.on) togglePad(); setPadKey(k); } }));
  return [...acts, ...songs, ...pls, ...pads];
}
let palSel = 0, palList = [];
function renderPalette() {
  const q = $('#palInput').value.trim().toLowerCase();
  palList = paletteItems().filter(it => !q || (it.label + ' ' + (it.sub || '')).toLowerCase().includes(q)).slice(0, 60);
  palSel = Math.min(palSel, Math.max(0, palList.length - 1));
  let g = '';
  $('#palList').innerHTML = palList.length ? palList.map((it, i) => (it.group !== g ? `<li class="pal-group">${esc(g = it.group)}</li>` : '')
    + `<li class="pal-item ${i === palSel ? 'sel' : ''}" data-i="${i}" role="option" aria-selected="${i === palSel}"><span class="t">${esc(it.label)}</span>`
    + (it.sub ? `<span class="sub">${esc(it.sub)}</span>` : '') + (it.key ? `<kbd>${esc(it.key)}</kbd>` : '') + '</li>').join('')
    : '<li class="pal-empty">No results</li>';
  $('#palList .sel')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() { $('#palInput').value = ''; palSel = 0; renderPalette(); $('#palDlg').showModal(); $('#palInput').focus(); }
function runPalette(i) { const it = palList[i]; $('#palDlg').close(); if (it) it.run(); }
$('#palInput').oninput = () => { palSel = 0; renderPalette(); };
$('#palInput').onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % Math.max(1, palList.length); renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(palSel); }
};
$('#palList').onclick = e => { const li = e.target.closest('.pal-item'); if (li) runPalette(Number(li.dataset.i)); };
$('#palDlg').onclick = e => { if (e.target === $('#palDlg')) $('#palDlg').close(); };
$('#palBtn').onclick = openPalette;
