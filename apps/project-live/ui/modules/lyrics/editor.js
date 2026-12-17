// Lyrics › the song editor sheet.
import { app, dialog } from '/framework/core.js';
import { esc, ic } from '/framework/kit.js';
import { groupColor } from '../../shared.js';
import { ui } from './ui.js';

let dlg, editing = null, arrangement = [];
const f = n => dlg.querySelector(`[name="${n}"]`);

const sectionNames = text => [...new Set(text.split('\n').map(l => l.trim().match(/^\[(.+)\]$/)).filter(Boolean).map(m => m[1].trim()))];

function renderArrangement() {
  const names = sectionNames(f('text').value);
  dlg.querySelector('[data-r="sections"]').innerHTML = names.map(n => `<button type="button" class="chip outline" data-add="${esc(n)}" style="--c:${groupColor(n)}">${ic('plus', 'sm')}${esc(n)}</button>`).join('')
    || '<span class="hint">Add [Section] names in the lyrics to arrange them</span>';
  dlg.querySelector('[data-r="order"]').innerHTML = arrangement.map((n, i) => `<button type="button" class="chip solid" data-rm="${i}" style="--c:${groupColor(n)}" title="Remove">${esc(n)}${ic('x', 'sm')}</button>`).join('')
    || '<span class="hint">Default order</span>';
}

export function initEditor() {
  dlg = dialog(`<form method="dialog" class="sheet wide">
    <header><h2 data-r="title">New Song</h2><p>Put section names in [brackets]. A blank line starts a new slide.</p></header>
    <div class="body form">
      <label class="span2">Title<input class="field" name="title" required autocomplete="off"></label>
      <label>CCLI number<input class="field" name="ccli" autocomplete="off"></label>
      <label class="span2">Artist / author<input class="field" name="artist" autocomplete="off"></label>
      <label>Key · BPM<span class="pair"><input class="field" name="key" placeholder="G" autocomplete="off"><input class="field" name="bpm" placeholder="72" autocomplete="off"></span></label>
      <label class="span3">Lyrics<textarea class="field mono" name="text" rows="14" spellcheck="false" placeholder="[Verse 1]&#10;First line&#10;Second line&#10;&#10;[Chorus]&#10;..."></textarea></label>
      <div class="span3 lab">Arrangement <small>Click a section to add it, a chip to remove it. Empty means the order above.</small>
        <div class="chips well" data-r="sections"></div><div class="chips well" data-r="order"></div></div>
    </div>
    <footer><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></footer></form>`);
  f('text').addEventListener('input', renderArrangement);
  dlg.addEventListener('click', e => {
    const a = e.target.closest('[data-add]'), r = e.target.closest('[data-rm]');
    if (a) { arrangement.push(a.dataset.add); renderArrangement(); }
    if (r) { arrangement.splice(Number(r.dataset.rm), 1); renderArrangement(); }
  });
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save' || !f('title').value.trim()) return;
    app.send({ type: 'song_save', id: editing, title: f('title').value, artist: f('artist').value, text: f('text').value,
      arrangement, ccli: f('ccli').value, key: f('key').value, bpm: f('bpm').value });
    if (!editing) ui.pendingTitle = f('title').value.trim();
  });
}

export function openEditor(s) {
  editing = s ? s.id : null;
  dlg.querySelector('[data-r="title"]').textContent = s ? 'Edit Song' : 'New Song';
  for (const k of ['title', 'artist', 'ccli', 'key', 'bpm', 'text']) f(k).value = s?.[k] || '';
  arrangement = [...(s?.arrangement || [])];
  renderArrangement();
  dlg.returnValue = '';
  dlg.showModal();
}
