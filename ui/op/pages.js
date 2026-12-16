'use strict';
// Part of the operator window (see main.js for the load order).

// ---- pages (Resolve-style bar at the bottom) --------------------------------------------------------
const PAGES = ['media', 'show', 'lights', 'ai', 'screens'];
let page = PAGES.includes(store.get('page', 'show')) ? store.get('page', 'show') : 'show';
const heardFeed = [];
const slideText = (s, i) => s?.sections.flatMap(x => x.slides).find(x => x.i === i)?.text || '';
function setPage(p) {
  if (!PAGES.includes(p)) return;
  page = p; store.set('page', p);
  renderPage(true);
}
function lightsPage() {
  const g = S.lighting;
  if (!g) return '<div class="pg-pad"><h1>Lights</h1><p class="sub">Lighting is not available</p></div>';
  const p = lightsParts();
  const n = Math.min(g.fixtures, 48);
  let i0 = 0; const firsts = {};
  g.groups.forEach(x => { firsts[i0] = x.name; i0 += x.count; });
  const fx = Array.from({ length: n }, (_, i) => `<div class="fx" data-f="${i}" style="left:${4 + 92 * (i + 0.5) / n}%" title="${esc(firsts[i] || '')} ${i + 1}"><div class="beam"></div><div class="pool"></div><div class="head"></div></div>`).join('');
  return `<div class="pg"><div class="pg-main">
    <div class="stage" id="stage"><div class="truss"></div>${fx}
      <span class="tag">${g.groups.map(x => `${x.count}× ${esc(x.name.toUpperCase())}`).join(' · ')}${g.fixtures > n ? ` · showing ${n} of ${g.fixtures}` : ''}</span>
      <span class="bpm">${esc(g.look)}${g.fx !== 'static' ? ' · ' + g.fx.toUpperCase() : ''}${g.bpm ? ` · ${Math.round(g.bpm)} BPM` : ''}</span></div>
    <div class="big-ctl"><button class="btn ${g.blackout ? 'on-red' : ''}" data-light-do="blackout">${g.blackout ? 'BLACKOUT ON' : 'BLACKOUT'}</button>
      <button class="btn" data-light-do="flash">FLASH</button>
      <button class="btn" data-light-do="new-look">+ Look</button>
      <button class="btn" data-light-do="patch">Patch…</button></div>
    <div class="box"><div class="box-title">LOOKS<span class="sub">Hover a look and click Edit to change it</span></div>${p.looksHtml.replace('class="looks"', 'class="looks big"')}</div>
  </div><div class="pg-side">${p.settings}</div></div>`;
}
function aiPage() {
  return `<div class="pg"><div class="pg-main">
    <div class="now"><div><div class="k" id="apKind">NOW ON PROGRAM</div><div class="t" id="apTitle">—</div>
      <div class="cur" id="apCur"></div><div class="nxt" id="apNext"></div></div>
      <div class="ring" id="apRing"><div><div><b id="apConf">–</b><span>SURE</span></div></div></div></div>
    <div class="lvl"><span>INPUT</span><div class="bar"><i id="apLvl"></i></div><span id="apDb">– dB</span></div>
    <div class="box" style="margin-top:18px"><div class="box-title">WHAT THE AI HEARS</div><ul class="feed" id="apFeed"></ul></div>
  </div><div class="pg-side">${inspAI()}</div></div>`;
}
function renderPage(entered = false) {
  if (!S) return;
  document.body.dataset.page = page;
  $$('#pagebar button').forEach(b => b.classList.toggle('sel', b.dataset.page === page));
  const el = $('#page');
  el.hidden = page === 'show';
  if (page === 'show') { el.innerHTML = ''; return; }
  if (page === 'lights') { el.innerHTML = lightsPage(); renderRig(); }
  else if (page === 'ai') { el.innerHTML = aiPage(); renderLive(); }
  else if (page === 'media') mediaPage(entered);
  else if (page === 'screens') screensPage(entered);
}
let mediaFilter = 'all';
const keepSide = box => box.contains(document.activeElement) && document.activeElement.matches('input, select, textarea');
function mediaPage(entered) {
  if (entered || !$('#mpBody')) $('#page').innerHTML = `<div class="pg"><div class="pg-main">
    <div class="mp-hero"><div class="screen pgm"><iframe src="/audience?monitor=1" title="Program" tabindex="-1"></iframe><span class="air-tag">PROGRAM</span></div>
      <div class="mp-info" id="mpInfo"></div></div>
    <div id="mpBody"></div></div><div class="pg-side" id="mpSide"></div></div>`;
  const ml = S.media_layer && mediaItem(S.media_layer.id);
  const bg = S.theme.bg.startsWith('media:') && mediaItem(S.theme.bg.slice(6));
  const nv = L.media.filter(m => m.kind === 'video').length;
  $('#mpInfo').innerHTML = `<div class="k">${ml ? '<i class="live-dot"></i>ON THE MEDIA LAYER' : 'MEDIA LAYER'}</div>
    <div class="t">${ml ? esc(ml.name) : 'Nothing playing'}</div>
    <div class="sub">${ml ? (ml.kind === 'video' ? 'Video · plays on Program over the background' : 'Image · on Program') : 'Click any item below to put it on Program.'}</div>
    <div class="stats"><div><b>${L.media.length - nv}</b><span>IMAGES</span></div><div><b>${nv}</b><span>VIDEOS</span></div>
      <div><b class="ell">${bg ? esc(bg.name) : esc(S.theme.bg)}</b><span>BACKGROUND</span></div></div>
    <div class="acts">${ml ? `<button class="btn" data-clear="media">${ic('x', 'sm')}Stop media</button>` : ''}<button class="btn primary" data-do="addmedia">${ic('plus', 'sm')}Add Media</button></div>`;
  const list = L.media.filter(m => mediaFilter === 'all' || (mediaFilter === 'video') === (m.kind === 'video'));
  $('#mpBody').innerHTML = `<div class="doc-head" style="margin-top:22px"><h1>Library</h1><span class="sub">${list.length} item${list.length === 1 ? '' : 's'}</span><span class="grow"></span>
      ${segHtml('', [['all', 'All'], ['image', 'Images'], ['video', 'Videos']], mediaFilter, 'data-mfilter')}</div>
    ${list.length ? `<div class="media-grid big">${list.map(m => {
      const on = S.media_layer?.id === m.id, isBg = S.theme.bg === 'media:' + m.id;
      return `<div class="media-card ${on ? 'on' : ''}">${thumb(m)}<span class="play">${ic('play', 'sm')}${on ? 'On Program' : 'Play'}</span>
        ${on ? '<span class="air">ON AIR</span>' : isBg ? '<span class="air bgt">BACKGROUND</span>' : ''}
        <div class="foot"><span class="t">${esc(m.name)}</span>
          <button class="btn sm ${isBg ? 'on' : ''}" data-bg="${esc(m.id)}" title="Use behind the lyrics">Background</button>
          <button class="btn sm plain" data-rm-media="${esc(m.id)}" title="Remove from Project Live (the file is not deleted)">${ic('trash', 'sm')}</button></div></div>`;
    }).join('')}</div>`
    : `<div class="blank">${ic('photo')}<h2>${L.media.length ? 'Nothing here' : 'No media yet'}</h2><p>${L.media.length ? 'Try another filter.' : 'Images and videos are played from where they are on disk.'}</p></div>`}`;
  if (!keepSide($('#mpSide'))) $('#mpSide').innerHTML = inspShow();
}
const OUTS = [['audience', 'Audience', 'Lyrics, media and messages for the room', '/audience?monitor=1'], ['stage', 'Stage', 'Confidence monitor for the band', '/stage']];
function screensPage(entered) {
  if (entered || !$('#scDisplays')) {
    $('#page').innerHTML = `<div class="pg"><div class="pg-main">
      <div class="doc-head"><h1>Screens</h1><span class="sub">Live views of every output</span></div>
      <div class="outs">${OUTS.map(([k, n, d, src]) => `<div class="out-card" id="oc-${k}">
        <div class="screen"><iframe src="${src}" title="${n}" tabindex="-1"></iframe><span class="air-tag" data-st>…</span></div>
        <div class="oc-head"><div><div class="t">${ic(k === 'audience' ? 'display' : 'music')}${n}</div><div class="sub">${d}</div></div><span data-ctl></span></div>
        <div data-sel></div></div>`).join('')}</div>
      <div class="box" style="margin-top:20px"><div class="box-title">DISPLAYS</div><div class="disp-map" id="scDisplays"></div></div>
    </div><div class="pg-side" id="scSide"></div></div>`;
    fillScreens();
  }
  if (!keepSide($('#scSide'))) $('#scSide').innerHTML = stageBox();
}
async function fillScreens() {
  const displays = pl ? await pl.displays().catch(() => []) : [];
  const open = pl ? await pl.outputs().catch(() => []) : [];
  if (page !== 'screens' || !$('#scDisplays')) return;
  for (const [k] of OUTS) {
    const c = $('#oc-' + k), on = open.includes(k), saved = store.get('display.' + k, null);
    c.classList.toggle('on', on);
    c.querySelector('[data-st]').textContent = on ? 'LIVE' : pl ? 'CLOSED' : 'PREVIEW';
    c.querySelector('[data-ctl]').innerHTML = `<button class="btn ${on ? 'on' : 'primary'}" data-out="${k}">${on ? 'Close' : 'Open'}</button>`;
    c.querySelector('[data-sel]').innerHTML = pl ? `<select class="field" data-out-display="${k}"><option value="">Automatic</option>${displays.map(d =>
      `<option value="${d.index}" ${saved === d.index ? 'selected' : ''}>${esc(d.name)} · ${d.width}×${d.height}${d.primary ? ' (this screen, window)' : ' (fullscreen)'}</option>`).join('')}</select>` : '';
  }
  const maxW = Math.max(1, ...displays.map(d => d.width));
  $('#scDisplays').innerHTML = displays.length ? displays.map(d => {
    const outs = OUTS.filter(([k]) => store.get('display.' + k, null) === d.index).map(([k, n]) => `<span class="chip ${open.includes(k) ? 'on' : ''}">${n}</span>`).join('');
    return `<div class="disp ${d.primary ? 'main' : ''}" style="width:${Math.round(60 + 160 * d.width / maxW)}px;aspect-ratio:${d.width}/${d.height}">
      <div class="nm">${esc(d.name)}</div><div class="res">${d.width}×${d.height}${d.primary ? ' · this Mac' : ''}</div><div class="chips">${outs}</div></div>`;
  }).join('') : `<p class="sub">${pl ? 'No displays found.' : 'Outputs open as browser windows. Use the desktop app to send them to a second screen.'}</p>`;
}
function renderAIPage() {
  if (page !== 'ai' || !$('#apFeed')) return;
  const on = LV.mode && LV.mode !== 'idle';
  const db = on && LV.level_db != null ? LV.level_db : null;
  $('#apLvl').style.width = db == null ? '100%' : 100 - Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
  $('#apDb').textContent = db == null ? '– dB' : `${Math.round(db)} dB`;
  if (LV.heard && LV.heard !== heardFeed[0]?.text) {
    heardFeed.unshift({ text: LV.heard, t: new Date().toLocaleTimeString([], { hour12: false }) });
    heardFeed.length = Math.min(heardFeed.length, 14);
  }
  $('#apFeed').innerHTML = heardFeed.map(h => `<li><time>${h.t}</time><span>${esc(h.text)}</span></li>`).join('')
    || `<li><time>—</time><span>${S.audio.mode === 'listen' ? 'Listening…' : 'Press Listen and play or sing a song'}</span></li>`;
  const s = song(S.live.song), i = S.live.slide;
  const ls = LV.lyric_song && song(LV.lyric_song);
  $('#apTitle').textContent = s ? s.title : ls ? ls.title : '—';
  $('#apCur').textContent = s && i != null ? slideText(s, i) : '';
  $('#apNext').textContent = s && i != null && slideText(s, i + 1) ? 'Next: ' + slideText(s, i + 1) : '';
  $('#apKind').textContent = s && i != null ? `NOW ON PROGRAM · SLIDE ${i + 1} / ${s.n_slides}` : 'NOTHING ON PROGRAM';
  const c = LV.mode === 'listen' ? (LV.status === 'following' ? LV.match : LV.confidence) : null;
  $('#apRing').style.setProperty('--p', c == null ? 0 : Math.round(c * 100));
  $('#apConf').textContent = c == null ? '–' : Math.round(c * 100) + '%';
}
$('#pagebar').onclick = e => { const b = e.target.closest('[data-page]'); if (b) setPage(b.dataset.page); };
