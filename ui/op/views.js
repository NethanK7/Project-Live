'use strict';
// Part of the operator window (see main.js for the load order).

// ---- toolbar ----------------------------------------------------------------------
function renderToolbar() {
  $$('#mode button').forEach(b => b.classList.toggle('sel', b.dataset.v === S.mode));
  $$('#clickTarget button').forEach(b => b.classList.toggle('sel', b.dataset.v === clickTarget));
  $('#tbPlaylist').textContent = activePl() ? '· ' + activePl().name : '';
}

function renderSongBar() {
  const bar = $('#songBar');
  if (!bar || !S) return;
  const s = song(S.live.song) || (LV.mode === 'listen' && LV.song && song(LV.song))
    || (LV.mode === 'listen' && LV.lyric_song && song(LV.lyric_song))
    || (view.kind === 'song' && song(view.id));
  if (!s || !s.n_slides) {
    bar.innerHTML = '<span class="sb-empty">No song active</span>';
    return;
  }
  const activeSlide = S.live.song === s.id ? S.live.slide
    : (LV.mode === 'listen' && LV.lyric_song === s.id && LV.lyric_slide != null ? LV.lyric_slide : null);
  const preSlide = S.preview?.song === s.id ? S.preview.slide : null;
  let curSec = '';
  const segs = [];
  s.sections.forEach((sec, si) => {
    const col = groupColor(sec.name);
    sec.slides.forEach((sl, j) => {
      if (sl.i === activeSlide) curSec = sec.name;
      const cls = ['sb-seg'];
      if (si > 0 && j === 0) cls.push('gap');
      if (activeSlide != null && sl.i < activeSlide) cls.push('past');
      if (sl.i === activeSlide) cls.push('now');
      else if (sl.i === preSlide) cls.push('pre');
      segs.push(`<div class="${cls.join(' ')}" style="--c:${col}" data-song="${esc(s.id)}" data-i="${sl.i}" title="Slide ${sl.i + 1} · ${esc(sec.name)}"></div>`);
    });
  });
  const f = LV.mode === 'listen' && LV.status === 'following' && LV.song === s.id && LV.dur;
  const posText = (activeSlide != null ? `Slide ${activeSlide + 1} / ${s.n_slides}` : `${s.n_slides} slides`)
    + (f ? ` · ${mmss(LV.pos)} / ${mmss(LV.dur)}` : '')
    + (LV.mode === 'listen' && LV.live_key ? ` · ${LV.live_key}` : '')
    + (LV.mode === 'listen' && LV.tempo ? ` · ${LV.tempo} BPM` : '');
  bar.innerHTML = `<span class="sb-title">${esc(s.title)}</span>`
    + (curSec ? `<span class="sb-sec" style="--c:${groupColor(curSec)}"><i></i>${esc(curSec)}</span>` : '')
    + `<div class="sb-track">${segs.join('')}</div>`
    + '<span class="sb-pos"></span>';
  bar.querySelector('.sb-pos').textContent = posText;   // the clock ticks every second: update it in place
}

// ---- sidebar ------------------------------------------------------------------------
function renderSidebar() {
  const p = activePl();
  $('#plSelect').innerHTML = L.playlists.lists.map(x => `<option value="${esc(x.id)}" ${x.id === p?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const liveSong = S?.live.song;
  $('#playlist').innerHTML = (p?.items || []).map((it, i) => {
    if (it.type === 'header') return `<li class="row header" draggable="true" data-idx="${i}"><span class="t">${esc(it.text)}</span>
      <span class="end"><button class="mini hov" data-act="rm" title="Remove">${ic('x', 'sm')}</button></span></li>`;
    if (it.type === 'media') {
      const m = mediaItem(it.id); if (!m) return '';
      const on = S?.media_layer?.id === m.id;
      return `<li class="row ${on ? 'live-row' : ''}" draggable="true" data-idx="${i}" data-media="${esc(m.id)}" tabindex="0">
        ${ic(m.kind === 'video' ? 'video' : 'photo')}<span class="t">${esc(m.name)}</span>
        <span class="end">${on ? '<span class="pill live nohov">ON</span>' : ''}<button class="mini hov" data-act="rm" title="Remove from playlist">${ic('x', 'sm')}</button></span></li>`;
    }
    const s = song(it.id); if (!s) return '';
    const sel = view.kind === 'song' && view.id === s.id;
    const next = LV.mode === 'listen' && LV.expect === s.id && liveSong !== s.id;
    return `<li class="row ${sel ? 'sel' : ''} ${liveSong === s.id ? 'live-row' : ''}" draggable="true" data-idx="${i}" data-song="${esc(s.id)}" tabindex="0">
      ${ic('music')}<span class="t">${esc(s.title)}</span>
      <span class="end nohov">${liveSong === s.id ? '<span class="pill live">LIVE</span>' : next ? '<span class="pill ai">NEXT</span>' : ''}</span>
      <span class="end"><button class="mini hov" data-act="rm" title="Remove from playlist">${ic('x', 'sm')}</button></span></li>`;
  }).join('') || '<li class="empty-hint">Drag songs or media here, or press + on a song below.</li>';

  const q = query.trim().toLowerCase();
  const songs = L.songs.filter(s => !q || s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q) || s.text.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title));
  $('#library').innerHTML = songs.map(s => {
    const sel = view.kind === 'song' && view.id === s.id;
    return `<li class="row ${sel ? 'sel' : ''}" draggable="true" data-song="${esc(s.id)}" tabindex="0" title="${esc(s.artist)}">
      ${ic('music')}<span class="t">${esc(s.title)}</span>
      <span class="end nohov">${s.learned ? `<span class="muted" title="Learned from a recording">${ic('sparkle', 'sm')}</span>` : ''}</span>
      <span class="end"><button class="mini hov" data-act="add" title="Add to playlist">${ic('plus', 'sm')}</button></span></li>`;
  }).join('') || `<li class="empty-hint">${q ? 'No songs match.' : 'No songs yet. Press + to write one.'}</li>`;

  $('#mediaMini').innerHTML = L.media.slice(0, 9).map(m => thumb(m, 'mini')).join('')
    || '<div class="empty-hint" style="grid-column:1/-1">Add images and videos for backgrounds and cues.</div>';
}

function thumb(m, cls = '') {
  const on = S?.media_layer?.id === m.id;
  const src = `/media/${encodeURIComponent(m.id)}`;
  return `<div class="thumb ${cls} ${on ? 'on' : ''}" draggable="true" data-media="${esc(m.id)}" title="${esc(m.name)}" tabindex="0" role="button">
    ${m.kind === 'video' ? `<video src="${src}#t=1" muted preload="metadata" playsinline></video>` : `<img src="${src}" alt="" loading="lazy">`}
    <span class="kind">${ic(m.kind === 'video' ? 'video' : 'photo', 'sm')}</span></div>`;
}

// ---- main document (slides or media) -----------------------------------------------------
function renderDoc() {
  const doc = $('#doc');
  if (view.kind === 'media') return renderMediaDoc(doc);
  const s = song(view.id);
  if (!s) {
    doc.innerHTML = `<div class="blank">${ic('music')}<h2>No song selected</h2><p>Pick a song in the sidebar, write a new one, or import lyric files.</p>
      <div style="display:flex;gap:8px"><button class="btn primary" data-do="new">${ic('plus')}New Song</button><button class="btn" data-do="import">${ic('import')}Import</button></div></div>`;
    return;
  }
  const rec = S.audio.mode === 'record' && S.audio.song === s.id;
  const cues = {};
  s.cues.forEach(c => (cues[c.slide] = cues[c.slide] || []).push(mmss(c.t)));
  const P = S.preview, bg = S.theme.bg.startsWith('media:') ? 'none' : S.theme.bg;
  const inPl = (activePl()?.items || []).some(i => i.type === 'song' && i.id === s.id);
  doc.innerHTML = `
    <div class="doc-head">
      <h1>${esc(s.title)}</h1>
      <span class="meta">
        ${s.key ? `<span class="pill">Key ${esc(s.key)}</span>` : ''}${s.bpm ? `<span class="pill">${esc(s.bpm)} BPM</span>` : ''}
        ${s.ccli ? `<span class="pill">CCLI ${esc(s.ccli)}</span>` : ''}
        ${s.learned ? `<span class="pill ok" title="The app can recognise this song from its music">${ic('sparkle', 'sm')}Learned · ${mmss(s.duration)} · ${s.cues.length} cues</span>`
                    : '<span class="pill" title="Found by its lyrics. Record it once to also recognise the music.">Lyrics only</span>'}
      </span>
      <span class="grow"></span>
      ${inPl ? '' : `<button class="btn sm" data-do="addpl">${ic('plus', 'sm')}Playlist</button>`}
      <button class="btn sm ${rec ? 'on' : ''}" data-do="teach" style="${rec ? 'background:var(--red)' : ''}" title="Record the band playing this song so the app learns its music">${ic('record', 'sm')}${rec ? 'Stop & Save' : 'Teach'}</button>
      <button class="btn sm" data-do="edit">${ic('edit', 'sm')}Edit</button>
      <button class="btn sm plain" data-do="delete" title="Delete song">${ic('trash', 'sm')}</button>
    </div>
    <div class="doc-sub">${esc(s.artist)}${rec ? ' · <b style="color:var(--red)">Recording: click each slide as it is sung</b>' : ''}</div>
    ${s.sections.map(sec => `
      <div class="group"><div class="group-name" style="--c:${groupColor(sec.name)}"><i></i>${esc(sec.name)}</div>
      <div class="slides">${sec.slides.map(sl => {
        const live = S.live.song === s.id && S.live.slide === sl.i;
        const pre = !live && P && P.song === s.id && P.slide === sl.i;
        return `<div class="card ${live ? 'live' : ''} ${live && S.slide_hidden ? 'hidden-live' : ''} ${pre ? 'pre' : ''} ${pre && P.by === 'ai' ? 'ai' : ''}"
            style="--c:${groupColor(sec.name)}" data-i="${sl.i}" tabindex="0" role="button" aria-label="Slide ${sl.i + 1}${live ? ', on Program' : pre ? ', in Preview' : ''}">
          ${live ? '<span class="badge">LIVE</span>' : pre ? '<span class="badge">NEXT</span>' : ''}
          <div class="face bg-${esc(bg)}">${esc(sl.text)}</div>
          <div class="foot"><span class="n">${sl.i + 1}</span><span class="s">${esc(sec.name)}</span>${cues[sl.i] ? `<span class="cue">${cues[sl.i].join(' ')}</span>` : ''}</div>
        </div>`;
      }).join('')}</div></div>`).join('') || `<div class="blank"><h2>No slides yet</h2><p>Press Edit to add lyrics.</p></div>`}`;
}

function renderMediaDoc(doc) {
  doc.innerHTML = `<div class="doc-head"><h1>Media</h1><span class="grow"></span><button class="btn sm primary" data-do="addmedia">${ic('plus', 'sm')}Add Media</button></div>
    <div class="doc-sub">Click to play on Program. Set any item as the background behind the lyrics.</div>
    ${L.media.length ? `<div class="media-grid" style="margin-top:14px">${L.media.map(m => `
      <div class="media-card ${S.media_layer?.id === m.id ? 'on' : ''}">${thumb(m)}
        <div class="foot"><span class="t">${esc(m.name)}</span>
          <button class="btn sm" data-bg="${esc(m.id)}" title="Use behind the lyrics">${S.theme.bg === 'media:' + m.id ? ic('check', 'sm') : ''}Background</button>
          <button class="btn sm plain" data-rm-media="${esc(m.id)}" title="Remove from Project Live (the file is not deleted)">${ic('trash', 'sm')}</button></div></div>`).join('')}</div>`
    : `<div class="blank">${ic('photo')}<h2>No media yet</h2><p>Images and videos are played from where they are on disk.</p></div>`}`;
}

// ---- monitors and layers ----------------------------------------------------------------
function renderMonitors() {
  const P = S.preview, po = S.preview_output, o = S.output;
  $('#preInfo').textContent = P ? `${P.by === 'ai' ? 'AI suggests · ' : ''}${po.title} · ${po.section} · ${P.slide + 1}` : 'Nothing staged';
  $('#pgmInfo').textContent = S.black ? 'Faded to black' : o.title ? `${o.title} · ${o.section} · ${o.index + 1}/${o.count}${S.slide_hidden ? ' (text cleared)' : ''}`
    : o.media ? 'Media' : 'Empty';
  $('#take').disabled = !P;
  const on = (id, v) => $(id).classList.toggle('on', !!v);
  on('#lySlide', o.text && !S.slide_hidden); on('#lyMedia', S.media_layer); on('#lyProps', S.props.logo || S.props.timer);
  on('#lyMsg', S.message.on); on('#lyLogo', S.props.logo); on('#lyBlack', S.black);
}
