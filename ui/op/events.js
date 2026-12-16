'use strict';
// Part of the operator window (see main.js for the load order).

// ---- commands ---------------------------------------------------------------------------------------------
function slideClick(i, forceLive = false) {
  send({ type: forceLive || clickTarget === 'live' ? 'go' : 'preview', song: view.id, slide: i });
}
function selectSong(id) { view = { kind: 'song', id }; store.set('view', view); renderSidebar(); renderDoc(); renderSongBar(); if (tab === 'ai') renderInspector(); }
function toggleListen() { send(S.audio.mode === 'listen' ? { type: 'audio_stop' } : { type: 'listen_start' }); }
function toggleTeach() {
  if (S.audio.mode === 'record') return send({ type: 'audio_stop' });
  if (view.kind === 'song' && view.id) send({ type: 'record_start', song: view.id });
}
function addToPlaylist(item, at) {
  const p = activePl(); if (!p) return;
  const items = [...p.items];
  items.splice(at ?? items.length, 0, item);
  send({ type: 'playlist_items', id: p.id, items });
}

async function doAction(what, el) {
  const s = song(view.id);
  switch (what) {
    case 'new': return openSongEditor(null);
    case 'import': { const paths = await pickFiles('songs'); if (paths.length) send({ type: 'song_import', paths }); return; }
    case 'edit': return s && openSongEditor(s);
    case 'delete': if (s && await ask({ title: `Delete “${s.title}”?`, message: 'The song, its recording and its cues are removed.', ok: 'Delete', danger: true, input: false })) send({ type: 'song_delete', id: s.id }); return;
    case 'forget': if (s && await ask({ title: 'Forget the recording?', message: `The app will no longer recognise “${s.title}” from its music.`, ok: 'Forget', danger: true, input: false })) send({ type: 'forget', song: s.id }); return;
    case 'teach': return toggleTeach();
    case 'addpl': return s && addToPlaylist({ type: 'song', id: s.id });
    case 'addmedia': { const paths = await pickFiles('media'); if (paths.length) send({ type: 'media_add', paths }); return; }
    case 'mediaview': view = { kind: 'media' }; store.set('view', view); renderSidebar(); return renderDoc();
    case 'listen': return toggleListen();
    case 'openstage': return toggleOutput('stage');
    case 'msg': send({ type: 'message', text: $('#msgText').value, on: !S.message.on }); return;
    case 'stagemsg': send({ type: 'message', stage: true, text: $('#stageText').value, on: !S.stage_message.on }); return;
    case 'addtimer': { const name = await ask({ title: 'New timer', message: 'Name and length, e.g. “Walk-in 5:00”.', value: 'Countdown 5:00' }); if (!name) return;
      const m = name.match(/^(.*?)\s*([\d:]+)$/); send({ type: 'timer_add', name: (m ? m[1] : name) || 'Countdown', seconds: m ? parseDuration(m[2]) ?? 300 : 300 }); return; }
    case 'addinput': { const p = await pickFiles('audio'); if (p[0]) send({ type: 'input_add', path: p[0] }); return; }
    case 'devices': send({ type: 'devices_refresh' }); return;
    case 'renewpin': send({ type: 'remote', renew_pin: true }); setTimeout(renderSettings, 300); return;
  }
}

// ---- events ----------------------------------------------------------------------------------------------------
document.addEventListener('click', async e => {
  const t = e.target;
  const pop = $('#popover');
  if (!pop.hidden && !pop.contains(t) && !t.closest('#screensBtn')) pop.hidden = true;
  const d = t.closest('[data-do]'); if (d) return doAction(d.dataset.do, d);
  const th = t.closest('[data-theme]'); if (th) return send({ type: 'theme', key: th.dataset.theme, value: th.dataset.v });
  const cl = t.closest('[data-clear]'); if (cl) return send({ type: 'clear', layer: cl.dataset.clear });
  const le = t.closest('[data-look-edit]'); if (le) return openLookEditor(le.dataset.lookEdit);
  const ld = t.closest('[data-light-do]'); if (ld) return lightDo(ld.dataset.lightDo);
  const lk = t.closest('[data-look]'); if (lk) return send({ type: 'light_look', name: lk.dataset.look });
  const lo = t.closest('[data-light-out]'); if (lo) return send({ type: 'light_set', key: 'output', value: { ...S.lighting.output, protocol: lo.dataset.v } });
  const pk = t.closest('[data-pad-key]'); if (pk) return setPadKey(pk.dataset.padKey);
  if (t.closest('[data-pad-auto]')) return toggleAutoPad();
  if (t.closest('[data-pad-toggle]')) { if (pad.on) pad.auto = false; return togglePad(); }
  const q = t.closest('[data-quick]'); if (q) return send({ type: 'message', text: q.dataset.quick, on: true });
  const tc = t.closest('[data-tcmd]'); if (tc) return send({ type: 'timer', id: tc.closest('[data-timer]').dataset.timer, cmd: tc.dataset.tcmd });
  const td = t.closest('[data-tdel]'); if (td) return send({ type: 'timer_delete', id: td.closest('[data-timer]').dataset.timer });
  const te = t.closest('[data-tedit]');
  if (te) {
    const tm = S.timers.find(x => x.id === te.closest('[data-timer]').dataset.timer);
    const v = await ask({ title: 'Edit timer', message: 'Name and length, e.g. “Sermon 30:00”.', value: `${tm.name} ${mmss(tm.duration)}` });
    if (v) { const m = v.match(/^(.*?)\s*([\d:]+)$/); send({ type: 'timer_set', id: tm.id, name: m ? m[1] : v, seconds: m ? parseDuration(m[2]) : undefined }); }
    return;
  }
  const bgm = t.closest('[data-bg]'); if (bgm) return send({ type: 'theme', key: 'bg', value: S.theme.bg === 'media:' + bgm.dataset.bg ? 'aurora' : 'media:' + bgm.dataset.bg });
  const mf = t.closest('[data-mfilter]'); if (mf) { mediaFilter = mf.dataset.v; return renderPage(); }
  const rmm = t.closest('[data-rm-media]'); if (rmm) return send({ type: 'media_remove', id: rmm.dataset.rmMedia });
  const out = t.closest('[data-out]');
  if (out) { await toggleOutput(out.dataset.out); if (out.closest('#page')) { setTimeout(fillScreens, 400); return; } const c = out.closest('#popover') || $('#setPane'); setTimeout(() => refreshScreens(c), 400); return; }
  const card = t.closest('.card[data-i]'); if (card) return slideClick(Number(card.dataset.i));
  const th2 = t.closest('.thumb[data-media]'); if (th2) return send({ type: 'media_play', id: th2.dataset.media });
});
document.addEventListener('dblclick', e => { const card = e.target.closest('.card[data-i]'); if (card) slideClick(Number(card.dataset.i), true); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.themeSelect) send({ type: 'theme', key: t.dataset.themeSelect, value: t.value });
  else if (t.dataset.themeCheck) send({ type: 'theme', key: t.dataset.themeCheck, value: t.checked });
  else if (t.dataset.stage) send({ type: 'stage', key: t.dataset.stage, value: t.checked });
  else if (t.matches('[data-stage-timer]')) send({ type: 'stage', key: 'timer', value: t.value || null });
  else if (t.dataset.ai) send({ type: 'ai', key: t.dataset.ai, value: t.checked });
  else if (t.matches('[data-ai-model]')) send({ type: 'ai', key: 'model', value: t.value });
  else if (t.dataset.lightCheck) send({ type: 'light_set', key: t.dataset.lightCheck, value: t.checked });
  else if (t.dataset.lightSong) send({ type: 'light_set', key: 'song_map', value: { song: S.live.song, kind: t.dataset.lightSong, look: t.value || null } });
  else if (t.matches('[data-light-fade]')) send({ type: 'light_set', key: 'fade', value: t.value / 10 });
  else if (t.dataset.lightMap) send({ type: 'light_set', key: 'map', value: { kind: t.dataset.lightMap, look: t.value } });
  else if (t.dataset.light) send({ type: 'light_set', key: t.dataset.light, value: t.value / 100 });
  else if (t.matches('#lHost, #lUni')) send({ type: 'light_set', key: 'output', value: { ...S.lighting.output, host: $('#lHost').value, universe: Number($('#lUni').value) } });
  else if (t.dataset.tshow === 'audience') send({ type: 'prop', key: 'timer', value: t.checked ? t.closest('[data-timer]').dataset.timer : null });
  else if (t.dataset.tshow === 'stage') send({ type: 'stage', key: 'timer', value: t.checked ? t.closest('[data-timer]').dataset.timer : null });
  else if (t.matches('#msgText')) send({ type: 'message', text: t.value });
  else if (t.matches('#stageText')) send({ type: 'message', stage: true, text: t.value });
  else if (t.matches('[data-remote]')) { send({ type: 'remote', enabled: t.checked }); setTimeout(renderSettings, 300); }
  else if (t.matches('[data-osc]')) send({ type: 'osc', enabled: t.checked });
  else if (t.matches('#oscPort')) send({ type: 'osc', port: Number(t.value) });
  else if (t.matches('[data-channel]')) send({ type: 'input_select', source: 'mic', device: S.input.device, channel: t.value === '' ? null : Number(t.value) });
  else if (t.matches('[data-pad-follow]')) { pad.follow = t.checked; store.set('pad.follow', pad.follow); if (pad.follow) { pad.lastAuto = null; syncPadAuto(); } renderInspector(); }
  else if (t.dataset.outDisplay) { store.set('display.' + t.dataset.outDisplay, t.value === '' ? null : Number(t.value)); if (t.closest('#page')) fillScreens(); }
  else return;
  if (t.closest('#insp')) t.blur();
});
document.addEventListener('input', e => {
  if (e.target.type === 'range') {
    const r = e.target; r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%');
    const b = r.parentElement.querySelector('b'); if (b) b.textContent = r.matches('[data-light-fade]') ? (r.value / 10).toFixed(1) + ' s' : r.value + '%';
    if (r.matches('[data-pad-vol]')) {
      pad.vol = r.value / 100; store.set('pad.vol', pad.vol);
      if (pad.master && pad.ctx) pad.master.gain.setTargetAtTime(pad.vol * 0.45, pad.ctx.currentTime, 0.05);
    } else if (r.matches('[data-pad-warmth]')) {
      pad.warmth = r.value / 100; store.set('pad.warmth', pad.warmth);
      if (pad.filter && pad.ctx) pad.filter.frequency.setTargetAtTime(padCutoff(), pad.ctx.currentTime, 0.05);
    }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('#msgText')) { send({ type: 'message', text: e.target.value, on: true }); e.target.blur(); }
  if (e.key === 'Enter' && e.target.matches('#stageText')) { send({ type: 'message', stage: true, text: e.target.value, on: true }); e.target.blur(); }
});

$('#mode').onclick = e => { const b = e.target.closest('[data-v]'); if (b) send({ type: 'mode', value: b.dataset.v }); };
$('#padPill').onclick = () => togglePad();
$('#songBar').onclick = e => { const b = e.target.closest('.sb-seg'); if (b) send({ type: clickTarget === 'preview' ? 'preview' : 'go', song: b.dataset.song, slide: Number(b.dataset.i) }); };
$('#clickTarget').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { clickTarget = b.dataset.v; store.set('click', clickTarget); renderToolbar(); } };
$('#tabs').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { tab = b.dataset.v; store.set('tab', tab); $('#insp').scrollTop = 0; renderInspector(); } };
$('#take').onclick = () => send({ type: 'take' });
$('#prev').onclick = () => send({ type: 'step', delta: -1 });
$('#next').onclick = () => send({ type: 'step', delta: 1 });
$('#lyLogo').onclick = () => send({ type: 'prop', key: 'logo', value: !S.props.logo });
$('#lyBlack').onclick = () => send({ type: 'black' });
$('#listenBtn').onclick = toggleListen;
$('#screensBtn').onclick = showScreensPopover;
$('#settingsBtn').onclick = () => openSettings();
$('#setNav').onclick = e => { const r = e.target.closest('[data-v]'); if (r) { setPane = r.dataset.v; renderSettings(); } };
$('#setDone').onclick = () => $('#settingsDlg').close();
$('#toggleSidebar').onclick = () => { document.body.classList.toggle('no-sidebar'); store.set('sidebar', !document.body.classList.contains('no-sidebar')); };
if (store.get('sidebar', true) === false) document.body.classList.add('no-sidebar');
$('#search').oninput = e => { query = e.target.value; renderSidebar(); };
$('#newSong').onclick = () => openSongEditor(null);
$('#importSongs').onclick = () => doAction('import');
$('#addMedia').onclick = () => doAction('addmedia');
$('#mediaOpen').onclick = () => doAction('mediaview');
$('#plSelect').onchange = e => send({ type: 'playlist_activate', id: e.target.value });
$('#plNew').onclick = async () => { const n = await ask({ title: 'New playlist', value: 'Sunday Service', ok: 'Create' }); if (n) send({ type: 'playlist_new', name: n }); };
$('#plHeader').onclick = async () => { const n = await ask({ title: 'Section header', message: 'A divider in the playlist, e.g. “Worship”, “Sermon”.', value: 'Worship', ok: 'Add' }); if (n) addToPlaylist({ type: 'header', text: n }); };
$('#plMore').onclick = async () => {
  const p = activePl(); if (!p) return;
  const n = await ask({ title: 'Rename playlist', message: 'Clear the name to delete the playlist.', value: p.name, ok: 'Save' });
  if (n === null) return;
  if (n === '') { if (await ask({ title: `Delete “${p.name}”?`, ok: 'Delete', danger: true, input: false })) send({ type: 'playlist_delete', id: p.id }); }
  else send({ type: 'playlist_rename', id: p.id, name: n });
};
const zoom = store.get('zoom', 186);
$('#zoom').value = zoom; document.documentElement.style.setProperty('--card', zoom + 'px');
$('#zoom').addEventListener('input', e => { document.documentElement.style.setProperty('--card', e.target.value + 'px'); store.set('zoom', Number(e.target.value)); });

// sidebar lists: click, add, remove
$('#library').onclick = e => {
  const li = e.target.closest('[data-song]'); if (!li) return;
  if (e.target.closest('[data-act=add]')) return addToPlaylist({ type: 'song', id: li.dataset.song });
  selectSong(li.dataset.song);
};
$('#playlist').onclick = e => {
  const li = e.target.closest('[data-idx]'); if (!li) return;
  if (e.target.closest('[data-act=rm]')) {
    const p = activePl(); const items = [...p.items]; items.splice(Number(li.dataset.idx), 1);
    return send({ type: 'playlist_items', id: p.id, items });
  }
  if (li.dataset.song) selectSong(li.dataset.song);
  else if (li.dataset.media) send({ type: 'media_play', id: li.dataset.media });
};
$('#inputs').onclick = e => {
  const t = e.target.closest('.tile[data-key]'); if (!t || e.target.closest('.chsel')) return;
  const key = t.dataset.key, file = key.startsWith('file:');
  if (e.target.closest('[data-rm-input]')) return send({ type: 'input_remove', path: key.slice(5) });
  send(file ? { type: 'input_select', source: 'file', path: key.slice(5) } : { type: 'input_select', source: 'mic', device: Number(key.slice(4)) });
};
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-i], .tile[data-key], .row[data-song], .row[data-media], .thumb[data-media]')) {
    e.preventDefault(); e.stopPropagation(); e.target.click();
  }
}, true);

// drag and drop: library/media -> playlist, and reordering the playlist
document.addEventListener('dragstart', e => {
  const t = e.target.closest?.('[draggable=true]'); if (!t) return;
  let data;
  if (t.closest('#playlist')) data = { move: Number(t.dataset.idx) };
  else if (t.dataset.song) data = { item: { type: 'song', id: t.dataset.song } };
  else if (t.dataset.media) data = { item: { type: 'media', id: t.dataset.media } };
  if (!data) return;
  e.dataTransfer.setData('application/x-pl', JSON.stringify(data));
  e.dataTransfer.effectAllowed = 'copyMove';
});
const plEl = $('#playlist');
function dropIndex(e) {
  const rows = $$('[data-idx]', plEl);
  for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY < b.top + b.height / 2) return { idx: Number(r.dataset.idx), row: r, above: true }; }
  const last = rows[rows.length - 1];
  return { idx: rows.length ? Number(last.dataset.idx) + 1 : 0, row: last, above: false };
}
plEl.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('application/x-pl')) return;
  e.preventDefault();
  $$('.drop-above, .drop-below', plEl).forEach(r => r.classList.remove('drop-above', 'drop-below'));
  const d = dropIndex(e);
  if (d.row) d.row.classList.add(d.above ? 'drop-above' : 'drop-below'); else plEl.classList.add('drop-target');
});
plEl.addEventListener('dragleave', e => { if (!plEl.contains(e.relatedTarget)) { plEl.classList.remove('drop-target'); $$('.drop-above, .drop-below', plEl).forEach(r => r.classList.remove('drop-above', 'drop-below')); } });
plEl.addEventListener('drop', e => {
  e.preventDefault();
  plEl.classList.remove('drop-target');
  let data; try { data = JSON.parse(e.dataTransfer.getData('application/x-pl')); } catch (err) { return; }
  let { idx } = dropIndex(e);
  const p = activePl(); const items = [...p.items];
  if (data.move !== undefined) {
    const [it] = items.splice(data.move, 1);
    if (data.move < idx) idx -= 1;
    items.splice(idx, 0, it);
  } else items.splice(idx, 0, data.item);
  send({ type: 'playlist_items', id: p.id, items });
});

// keyboard shortcuts
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  const k = e.key, cmd = e.metaKey || e.ctrlKey;
  if (cmd) {
    const map = { k: openPalette, l: toggleListen, n: () => openSongEditor(null), f: () => $('#search').focus(), ',': () => openSettings(), '\\': () => $('#toggleSidebar').click() };
    if (map[k.toLowerCase()]) { e.preventDefault(); return map[k.toLowerCase()](); }
    if (/^[1-5]$/.test(k)) { e.preventDefault(); tab = ['show', 'messages', 'lights', 'pad', 'ai'][Number(k) - 1]; store.set('tab', tab); return renderInspector(); }
    return;
  }
  if (typing || e.altKey) return;
  if (e.shiftKey && /^Digit[1-5]$/.test(e.code)) { e.preventDefault(); return setPage(PAGES[Number(e.code.slice(5)) - 1]); }
  if (k === 'ArrowRight' || k === ' ') { e.preventDefault(); send({ type: 'step', delta: 1 }); }
  else if (k === 'ArrowLeft') { e.preventDefault(); send({ type: 'step', delta: -1 }); }
  else if (k === 'Enter') { e.preventDefault(); send({ type: 'take' }); }
  else if (k === 'Escape') send({ type: 'clear', layer: e.shiftKey ? 'all' : 'slide' });
  else if (k === 'b' || k === 'B') send({ type: 'black' });
  else if (k === 'l' || k === 'L') send({ type: 'prop', key: 'logo', value: !S.props.logo });
  else if (k === 'm' || k === 'M') send({ type: 'clear', layer: 'media' });
  else if (k === 'p' || k === 'P') { if (e.shiftKey) toggleAutoPad(); else togglePad(); }
  else if (/^[1-9]$/.test(k) && view.kind === 'song' && song(view.id) && Number(k) <= song(view.id).n_slides) slideClick(Number(k) - 1);
});

// a newly saved song opens once it arrives
setInterval(() => {
  if (pendingSelectTitle && L.songs.length) {
    const s = L.songs.find(x => x.title === pendingSelectTitle);
    if (s) { pendingSelectTitle = null; selectSong(s.id); }
  }
}, 200);
