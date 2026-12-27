// Lyrics: the main page. Library on the left, Preview / Program and the slides in the middle,
// the inspector on the right. Everything that runs the words on screen lives here.
import { app, ask, pickFiles } from '/framework/core.js';
import { $, esc, ic, mmss, parseDuration, patch, prefs, seg } from '/framework/kit.js';
import { groupColor } from '../../shared.js';
import { openEditor, initEditor } from './editor.js';
import { inspector } from './inspector.js';
import { focusSearch, initDragDrop, library } from './library.js';
import { set, ui } from './ui.js';

const send = c => app.send(c);

// ---- the centre column --------------------------------------------------------------------------
function monitors() {
  const S = app.S, P = S.preview, po = S.preview_output, o = S.output;
  const pre = P ? `${P.by === 'ai' ? 'AI suggests · ' : ''}${po.title} · ${po.section} · ${P.slide + 1}` : 'Nothing staged';
  const pgm = S.black ? 'Faded to black' : o.title ? `${o.title} · ${o.section} · ${o.index + 1}/${o.count}${S.slide_hidden ? ' · text cleared' : ''}` : o.media ? 'Media' : 'Empty';
  return `<div class="monitors">
    <figure class="mon pvw"><figcaption><span class="pill pvw">Preview</span><span class="t">${esc(pre)}</span></figcaption>
      <div class="screen" data-keep="pvw"><iframe src="/audience?view=preview&amp;monitor=1" title="Preview" tabindex="-1"></iframe></div></figure>
    <div class="transport">
      <button type="button" class="btn take" data-act="lyrics.take" ${P ? '' : 'disabled'} title="Send Preview to Program (Return)">TAKE</button>
      <div class="pair"><button type="button" class="btn" data-act="lyrics.step" data-v="-1" title="Previous slide (←)" aria-label="Previous slide">${ic('prev')}</button>
        <button type="button" class="btn" data-act="lyrics.step" data-v="1" title="Next slide (→ or Space)" aria-label="Next slide">${ic('next')}</button></div>
      ${seg('lyrics.click', [['live', 'Program'], ['preview', 'Preview']], ui.click, '', 'full sm')}
      <small>Click sends to</small>
    </div>
    <figure class="mon pgm"><figcaption><span class="pill pgm">Program</span><span class="t">${esc(pgm)}</span></figcaption>
      <div class="screen" data-keep="pgm"><iframe src="/audience?monitor=1" title="Program" tabindex="-1"></iframe></div></figure>
  </div>`;
}

function layers() {
  const S = app.S, o = S.output;
  const layer = (id, label, on, color, title) => `<button type="button" class="layer ${on ? 'on' : ''}" data-act="lyrics.clear" data-v="${id}" style="--c:${color}" title="${esc(title)}">${label}</button>`;
  return `<div class="layers">
    <span class="label">Layers</span>
    <button type="button" class="layer all" data-act="lyrics.clear" data-v="all" title="Clear everything (⇧Esc)">Clear all</button>
    <span class="vr"></span>
    ${layer('slide', 'Slide', o.text && !S.slide_hidden, 'var(--pvw)', 'Clear the lyrics (Esc)')}
    ${app.on('media') ? layer('media', 'Media', S.media_layer, 'var(--info)', 'Stop the media (M)') : ''}
    ${layer('props', 'Props', S.props.logo || S.props.timer, 'var(--purple)', 'Clear the logo and timer')}
    ${layer('messages', 'Message', S.message.on, 'var(--warn)', 'Hide the message')}
    <span class="vr"></span>
    <button type="button" class="layer ${S.props.logo ? 'on' : ''}" data-act="lyrics.logo" style="--c:var(--purple)" title="Show the logo (L)">Logo</button>
    <button type="button" class="layer black ${S.black ? 'on' : ''}" data-act="lyrics.black" style="--c:#fff" title="Fade to black (B)">Black</button>
    <span class="grow"></span>
    <label class="zoom" title="Slide size">${ic('grid', 'sm')}<input type="range" min="140" max="320" value="${ui.zoom}" data-input="lyrics.zoom" aria-label="Slide size"></label>
  </div>`;
}

function songbar() {
  const { S, LV } = app, listening = LV.mode === 'listen';
  const s = app.song(S.live.song) || (listening && (app.song(LV.song) || app.song(LV.lyric_song))) || app.song(ui.song);
  if (!s || !s.n_slides) return '<div class="songbar"><span class="muted">No song active</span></div>';
  const now = S.live.song === s.id ? S.live.slide : (listening && LV.lyric_song === s.id ? LV.lyric_slide : null);
  const pre = S.preview?.song === s.id ? S.preview.slide : null;
  let cur = '';
  const segs = s.sections.map((sec, si) => sec.slides.map((sl, j) => {
    if (sl.i === now) cur = sec.name;
    const c = ['seg-s', si > 0 && j === 0 && 'gap', now != null && sl.i < now && 'past', sl.i === now ? 'now' : sl.i === pre && 'pre'].filter(Boolean).join(' ');
    return `<button type="button" class="${c}" style="--c:${groupColor(sec.name)}" data-act="lyrics.barGo" data-song="${esc(s.id)}" data-v="${sl.i}" title="Slide ${sl.i + 1} · ${esc(sec.name)}" aria-label="Slide ${sl.i + 1}"></button>`;
  }).join('')).join('');
  const following = listening && LV.status === 'following' && LV.song === s.id && LV.dur;
  const pos = (now != null ? `${now + 1} / ${s.n_slides}` : `${s.n_slides} slides`) + (following ? ` · ${mmss(LV.pos)} / ${mmss(LV.dur)}` : '')
    + (listening && LV.live_key ? ` · ${LV.live_key}` : '') + (listening && LV.tempo ? ` · ${LV.tempo} BPM` : '');
  return `<div class="songbar"><b>${esc(s.title)}</b>${cur ? `<span class="sec" style="--c:${groupColor(cur)}">${esc(cur)}</span>` : ''}
    <div class="track">${segs}</div><span class="pos">${esc(pos)}</span></div>`;
}

function slides() {
  const S = app.S, s = app.song(ui.song);
  if (!s) return `<div class="empty">${ic('music')}<h2>No song selected</h2><p>Pick a song on the left, write a new one, or import lyric files.</p>
    <div class="row-acts"><button type="button" class="btn primary" data-act="lyrics.newSong">${ic('plus', 'sm')}New song</button><button type="button" class="btn" data-act="lyrics.import">${ic('import', 'sm')}Import</button></div></div>`;
  const cues = {};
  s.cues.forEach(c => (cues[c.slide] = cues[c.slide] || []).push(mmss(c.t)));
  const P = S.preview, bg = S.theme.bg.startsWith('media:') ? 'none' : S.theme.bg;
  const inPl = (app.playlist()?.items || []).some(i => i.type === 'song' && i.id === s.id);
  return `<div class="doc-head">
      <div><h1>${esc(s.title)}</h1><div class="sub">${esc(s.artist)}</div></div>
      <div class="meta">${s.key ? `<span class="pill nocase">Key ${esc(s.key)}</span>` : ''}${s.bpm ? `<span class="pill">${esc(s.bpm)} BPM</span>` : ''}${s.ccli ? `<span class="pill">CCLI ${esc(s.ccli)}</span>` : ''}
        ${s.learned ? `<span class="pill ok" title="Recognised from its music">${ic('sparkle', 'sm')}Learned · ${s.cues.length} cues</span>` : '<span class="pill" title="Found by its lyrics">Lyrics only</span>'}</div>
      <span class="grow"></span>
      ${inPl ? '' : `<button type="button" class="btn sm" data-act="lyrics.addToPlaylist" data-v="${esc(s.id)}">${ic('plus', 'sm')}Playlist</button>`}
      ${app.slot('lyrics.songActions', s).join('')}
      <button type="button" class="btn sm" data-act="lyrics.edit">${ic('edit', 'sm')}Edit</button>
      <button type="button" class="btn sm ghost icon" data-act="lyrics.delete" title="Delete song" aria-label="Delete song">${ic('trash', 'sm')}</button>
    </div>
    ${app.slot('lyrics.songNote', s).join('')}
    ${s.sections.map(sec => `<section class="group" style="--c:${groupColor(sec.name)}"><h4>${esc(sec.name)}</h4>
      <div class="cards">${sec.slides.map(sl => {
        const live = S.live.song === s.id && S.live.slide === sl.i;
        const pre = !live && P && P.song === s.id && P.slide === sl.i;
        return `<div class="card ${live ? 'live' : ''} ${live && S.slide_hidden ? 'dim' : ''} ${pre ? 'pre' : ''} ${pre && P.by === 'ai' ? 'ai' : ''}" data-act="lyrics.slide" data-dbl="lyrics.slideLive" data-v="${sl.i}"
            tabindex="0" role="button" aria-label="Slide ${sl.i + 1}${live ? ', on Program' : pre ? ', in Preview' : ''}">
          ${live ? '<span class="badge">LIVE</span>' : pre ? `<span class="badge">${P.by === 'ai' ? 'AI' : 'NEXT'}</span>` : ''}
          <div class="face bg-${esc(bg)}">${esc(sl.text)}</div>
          <div class="foot"><b>${sl.i + 1}</b><span>${esc(sec.name)}</span>${cues[sl.i] ? `<i>${cues[sl.i].join(' ')}</i>` : ''}</div>
        </div>`;
      }).join('')}</div></section>`).join('') || '<div class="empty"><h2>No slides yet</h2><p>Press Edit to add lyrics.</p></div>'}`;
}

// ---- helpers -------------------------------------------------------------------------------------
function select(id) { set('song', id); app.render(); }
function slideClick(i, live = false) { send({ type: live || ui.click === 'live' ? 'go' : 'preview', song: ui.song, slide: i }); }
function addToPlaylist(item, at) {
  const p = app.playlist(); if (!p) return;
  const items = [...p.items];
  items.splice(at ?? items.length, 0, item);
  send({ type: 'playlist_items', id: p.id, items });
}
const timerId = el => el.closest('[data-timer]').dataset.timer;
const msgCmd = (el, extra) => ({ type: 'message', ...(el.dataset.stage ? { stage: true } : {}), ...extra });

export default {
  id: 'lyrics', title: 'Lyrics', icon: 'lyrics', order: 1, page: true,
  liveRender: ['live'],                // the song bar and NEXT badges follow the AI
  css: '/ui/modules/lyrics/lyrics.css',
  about: 'Songs, playlists, Preview / Program, themes, messages and timers.',

  render() {
    return `<div class="split ${document.body.classList.contains('no-sidebar') ? 'no-left' : ''}">
      <aside class="side left" aria-label="Library">${library()}</aside>
      <div class="stagecol" style="--card:${ui.zoom}px">${monitors()}${layers()}${songbar()}<div class="doc">${slides()}</div></div>
      <aside class="side right" aria-label="Inspector">${inspector()}</aside></div>`;
  },

  onState() {
    const S = app.S;
    // follow the live song in the grid, and open a song that was just saved
    if (S.live.song && S.live.song !== ui.lastLive) set('song', S.live.song);
    ui.lastLive = S.live.song;
    if (ui.pendingTitle) { const s = app.L.songs.find(x => x.title === ui.pendingTitle); if (s) { ui.pendingTitle = null; set('song', s.id); } }
    if (!app.song(ui.song)) set('song', (app.playlist()?.items.find(i => i.type === 'song') || {}).id || app.L.songs[0]?.id || null);
  },

  actions: {
    select: el => select(el.dataset.v),
    search: el => { ui.query = el.value; app.render(); },
    addToPlaylist: (el, e) => { e?.stopPropagation(); addToPlaylist({ type: 'song', id: el.dataset.v }); },
    plRemove: (el, e) => { e.stopPropagation(); const p = app.playlist(); const items = [...p.items]; items.splice(Number(el.dataset.v), 1); send({ type: 'playlist_items', id: p.id, items }); },
    plNew: async () => { const n = await ask({ title: 'New playlist', value: 'Sunday Service', ok: 'Create' }); if (n) send({ type: 'playlist_new', name: n }); },
    plHeader: async () => { const n = await ask({ title: 'Section header', message: 'A divider in the playlist, e.g. “Worship”, “Sermon”.', value: 'Worship', ok: 'Add' }); if (n) addToPlaylist({ type: 'header', text: n }); },
    plEdit: async () => {
      const p = app.playlist(); if (!p) return;
      const n = await ask({ title: 'Rename playlist', message: 'Clear the name to delete the playlist.', value: p.name, ok: 'Save' });
      if (n === null) return;
      if (n === '') { if (await ask({ title: `Delete “${p.name}”?`, ok: 'Delete', danger: true, input: false })) send({ type: 'playlist_delete', id: p.id }); }
      else send({ type: 'playlist_rename', id: p.id, name: n });
    },
    newSong: () => openEditor(null),
    import: async () => { const paths = await pickFiles('songs'); if (paths.length) send({ type: 'song_import', paths }); },
    edit: () => { const s = app.song(ui.song); if (s) openEditor(s); },
    delete: async () => {
      const s = app.song(ui.song);
      if (s && await ask({ title: `Delete “${s.title}”?`, message: 'The song, its recording and its cues are removed.', ok: 'Delete', danger: true, input: false })) send({ type: 'song_delete', id: s.id });
    },
    slide: el => slideClick(Number(el.dataset.v)),
    slideLive: el => slideClick(Number(el.dataset.v), true),
    barGo: el => send({ type: ui.click === 'preview' ? 'preview' : 'go', song: el.dataset.song, slide: Number(el.dataset.v) }),
    click: el => { set('click', el.dataset.v); app.render(); },
    take: () => send({ type: 'take' }),
    step: el => send({ type: 'step', delta: Number(el.dataset.v) }),
    clear: el => send({ type: 'clear', layer: el.dataset.v }),
    logo: () => send({ type: 'prop', key: 'logo', value: !app.S.props.logo }),
    black: () => send({ type: 'black' }),
    zoom: el => { set('zoom', Number(el.value)); $('.page[data-page="lyrics"] .stagecol')?.style.setProperty('--card', el.value + 'px'); },
    tab: el => { set('tab', el.dataset.v); app.render(); },
    theme: el => send({ type: 'theme', key: el.dataset.k, value: el.dataset.v }),
    themeSelect: el => send({ type: 'theme', key: el.dataset.k, value: el.value }),
    themeCheck: el => send({ type: 'theme', key: el.dataset.k, value: el.checked }),
    msgText: el => send(msgCmd(el, { text: el.value })),
    msgShow: el => { send(msgCmd(el, { text: el.value, on: true })); el.blur(); },
    msgToggle: el => {
      const input = el.closest('.panel').querySelector('input');
      send(msgCmd(el, { text: input.value, on: !(el.dataset.stage ? app.S.stage_message : app.S.message).on }));
    },
    msgQuick: el => send({ type: 'message', text: el.dataset.v, on: true }),
    timer: el => send({ type: 'timer', id: timerId(el), cmd: el.dataset.v }),
    timerDelete: el => send({ type: 'timer_delete', id: timerId(el) }),
    timerShow: el => send(el.dataset.v === 'audience' ? { type: 'prop', key: 'timer', value: el.checked ? timerId(el) : null }
      : { type: 'stage', key: 'timer', value: el.checked ? timerId(el) : null }),
    timerAdd: async () => {
      const v = await ask({ title: 'New timer', message: 'Name and length, e.g. “Walk-in 5:00”.', value: 'Countdown 5:00' }); if (!v) return;
      const m = v.match(/^(.*?)\s*([\d:]+)$/);
      send({ type: 'timer_add', name: (m ? m[1] : v) || 'Countdown', seconds: m ? parseDuration(m[2]) ?? 300 : 300 });
    },
    timerEdit: async el => {
      const t = app.S.timers.find(x => x.id === timerId(el));
      const v = await ask({ title: 'Edit timer', message: 'Name and length, e.g. “Sermon 30:00”.', value: `${t.name} ${mmss(t.duration)}` });
      if (v) { const m = v.match(/^(.*?)\s*([\d:]+)$/); send({ type: 'timer_set', id: t.id, name: m ? m[1] : v, seconds: m ? parseDuration(m[2]) : undefined }); }
    },
  },

  keys: {
    'ArrowRight': ['Next slide', () => send({ type: 'step', delta: 1 })],
    ' ': ['Next slide', () => send({ type: 'step', delta: 1 })],
    'ArrowLeft': ['Previous slide', () => send({ type: 'step', delta: -1 })],
    'Enter': ['Take (Preview to Program)', () => send({ type: 'take' })],
    'Escape': ['Clear the lyrics', () => send({ type: 'clear', layer: 'slide' })],
    'shift+Escape': ['Clear everything', () => send({ type: 'clear', layer: 'all' })],
    'b': ['Fade to black', () => send({ type: 'black' })],
    'l': ['Logo', () => send({ type: 'prop', key: 'logo', value: !app.S.props.logo })],
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [String(n), [`Slide ${n} of the open song`, () => { const s = app.song(ui.song); if (s && n <= s.n_slides) slideClick(n - 1); }]])),
    'mod+n': ['New song', () => openEditor(null)],
    'mod+f': ['Search songs', () => { app.setPage('lyrics'); setTimeout(focusSearch, 0); }],
    'mod+\\': ['Show or hide the library', () => { document.body.classList.toggle('no-sidebar'); prefs.set('sidebar', !document.body.classList.contains('no-sidebar')); app.render(); }],
  },

  palette() {
    const S = app.S;
    return [
      { label: 'Take Preview to Program', hint: '↵', run: () => send({ type: 'take' }) },
      { label: 'Next slide', hint: '→', run: () => send({ type: 'step', delta: 1 }) },
      { label: 'Previous slide', hint: '←', run: () => send({ type: 'step', delta: -1 }) },
      { label: 'Clear all layers', hint: '⇧Esc', run: () => send({ type: 'clear', layer: 'all' }) },
      { label: 'Fade to black', hint: 'B', run: () => send({ type: 'black' }) },
      { label: 'Toggle logo', hint: 'L', run: () => send({ type: 'prop', key: 'logo', value: !S.props.logo }) },
      { label: 'New song', hint: '⌘N', run: () => openEditor(null) },
      { label: 'Import songs…', run: () => this.actions.import() },
      ...app.L.songs.map(s => ({ group: 'Songs', label: s.title, sub: s.artist, hint: s.key || '', run: () => { app.setPage('lyrics'); select(s.id); } })),
      ...app.L.playlists.lists.map(p => ({ group: 'Playlists', label: p.name, run: () => send({ type: 'playlist_activate', id: p.id }) })),
    ];
  },

  init() { initEditor(); initDragDrop(); },
};
