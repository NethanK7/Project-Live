// Lyrics › the library sidebar: playlist (drag to reorder), songs, media, search.
import { app } from '/framework/core.js';
import { $, $$, esc, ic, panel } from '/framework/kit.js';
import { thumb } from '../../shared.js';
import { ui } from './ui.js';

const mini = (act, icon, title, v = '') => `<button type="button" class="btn ghost icon xs" data-act="lyrics.${act}" ${v ? `data-v="${esc(v)}"` : ''} title="${esc(title)}" aria-label="${esc(title)}">${ic(icon, 'sm')}</button>`;

export function library() {
  const { S, L, LV } = app, p = app.playlist(), live = S.live.song;
  const items = (p?.items || []).map((it, i) => {
    const rm = `<button type="button" class="btn ghost icon xs hov" data-act="lyrics.plRemove" data-v="${i}" title="Remove from playlist" aria-label="Remove">${ic('x', 'sm')}</button>`;
    if (it.type === 'header') return `<li class="row header" draggable="true" data-idx="${i}"><span class="t">${esc(it.text)}</span>${rm}</li>`;
    if (it.type === 'media') {
      const m = app.mediaItem(it.id); if (!m) return '';
      const on = S.media_layer?.id === m.id;
      return `<li class="row ${on ? 'live' : ''}" draggable="true" data-idx="${i}" data-act="media.play" data-v="${esc(m.id)}" tabindex="0">
        ${ic(m.kind === 'video' ? 'video' : 'photo')}<span class="t">${esc(m.name)}</span>${on ? '<span class="pill pgm">ON</span>' : ''}${rm}</li>`;
    }
    const s = app.song(it.id); if (!s) return '';
    const next = LV.mode === 'listen' && LV.expect === s.id && live !== s.id;
    return `<li class="row ${ui.song === s.id ? 'sel' : ''} ${live === s.id ? 'live' : ''}" draggable="true" data-idx="${i}" data-act="lyrics.select" data-v="${esc(s.id)}" tabindex="0">
      ${ic('music')}<span class="t">${esc(s.title)}</span>${live === s.id ? '<span class="pill pgm">LIVE</span>' : next ? '<span class="pill accent">NEXT</span>' : ''}${rm}</li>`;
  }).join('') || '<li class="hint">Drag songs or media here, or press + on a song.</li>';

  const q = ui.query.trim().toLowerCase();
  const songs = L.songs.filter(s => !q || [s.title, s.artist, s.text].some(x => x.toLowerCase().includes(q))).sort((a, b) => a.title.localeCompare(b.title));
  const songRows = songs.map(s => `<li class="row ${ui.song === s.id ? 'sel' : ''}" draggable="true" data-drag-song="${esc(s.id)}" data-act="lyrics.select" data-v="${esc(s.id)}" tabindex="0" title="${esc(s.artist)}">
      ${ic('music')}<span class="t">${esc(s.title)}</span>${s.learned ? `<span class="muted" title="Learned from a recording">${ic('sparkle', 'sm')}</span>` : ''}
      <button type="button" class="btn ghost icon xs hov" data-act="lyrics.addToPlaylist" data-v="${esc(s.id)}" title="Add to playlist" aria-label="Add to playlist">${ic('plus', 'sm')}</button></li>`).join('')
    || `<li class="hint">${q ? 'No songs match.' : 'No songs yet. Press + to write one.'}</li>`;

  return `<div class="search">${ic('search', 'sm')}<input class="field" id="lySearch" data-input="lyrics.search" value="${esc(ui.query)}" placeholder="Search songs and lyrics" autocomplete="off" spellcheck="false"></div>
    <div class="scroll">
      ${panel('Playlist', `<ul class="list pl-list">${items}</ul>`, mini('plHeader', 'text', 'Add a section header') + mini('plEdit', 'edit', 'Rename or delete this playlist') + mini('plNew', 'plus', 'New playlist'), 'flat')}
      ${panel(`Songs · ${L.songs.length}`, `<ul class="list">${songRows}</ul>`, mini('import', 'import', 'Import .txt or OpenLyrics files') + mini('newSong', 'plus', 'New song (⌘N)'), 'flat')}
      ${app.on('media') ? panel('Media', `<div class="media-mini">${L.media.slice(0, 9).map(m => thumb(m, S.media_layer?.id === m.id)).join('') || '<div class="hint">Images and videos for backgrounds and cues.</div>'}</div>`,
        `<button type="button" class="btn ghost icon xs" data-act="shell.page" data-v="media" title="Open the Media page" aria-label="Media page">${ic('photo', 'sm')}</button>`, 'flat') : ''}
    </div>`;
}

// ---- drag and drop: songs and media into the playlist, and reordering it ---------------------------
function dropIndex(list, e) {
  const rows = $$('[data-idx]', list);
  for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY < b.top + b.height / 2) return { idx: Number(r.dataset.idx), row: r, above: true }; }
  const last = rows.at(-1);
  return { idx: rows.length ? Number(last.dataset.idx) + 1 : 0, row: last, above: false };
}
const clearMarks = list => $$('.drop-above, .drop-below', list).forEach(r => r.classList.remove('drop-above', 'drop-below'));

export function initDragDrop() {
  document.addEventListener('dragstart', e => {
    const t = e.target.closest?.('[draggable=true]'); if (!t) return;
    const data = t.closest('.pl-list') ? { move: Number(t.dataset.idx) }
      : t.dataset.dragSong ? { item: { type: 'song', id: t.dataset.dragSong } }
      : t.dataset.dragMedia ? { item: { type: 'media', id: t.dataset.dragMedia } } : null;
    if (!data) return;
    e.dataTransfer.setData('application/x-pl', JSON.stringify(data));
    e.dataTransfer.effectAllowed = 'copyMove';
  });
  document.addEventListener('dragover', e => {
    const list = e.target.closest?.('.pl-list');
    if (!list || !e.dataTransfer.types.includes('application/x-pl')) return;
    e.preventDefault();
    clearMarks(list);
    const d = dropIndex(list, e);
    if (d.row) d.row.classList.add(d.above ? 'drop-above' : 'drop-below'); else list.classList.add('drop-target');
  });
  document.addEventListener('dragleave', e => {
    const list = e.target.closest?.('.pl-list');
    if (list && !list.contains(e.relatedTarget)) { list.classList.remove('drop-target'); clearMarks(list); }
  });
  document.addEventListener('drop', e => {
    const list = e.target.closest?.('.pl-list'); if (!list) return;
    e.preventDefault();
    list.classList.remove('drop-target'); clearMarks(list);
    let data; try { data = JSON.parse(e.dataTransfer.getData('application/x-pl')); } catch { return; }
    let { idx } = dropIndex(list, e);
    const p = app.playlist(); if (!p) return;
    const items = [...p.items];
    if (data.move !== undefined) {
      const [it] = items.splice(data.move, 1);
      if (data.move < idx) idx -= 1;
      items.splice(idx, 0, it);
    } else items.splice(idx, 0, data.item);
    app.send({ type: 'playlist_items', id: p.id, items });
  });
}

export const focusSearch = () => $('#lySearch')?.focus();
