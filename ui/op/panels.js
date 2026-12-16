'use strict';
// Part of the operator window (see main.js for the load order).

// ---- dock: inputs and status ----------------------------------------------------------------
function renderDock() {
  const cur = S.input.source === 'file' ? `file:${S.input.path}` : `mic:${S.input.device}`;
  const busy = S.audio.mode !== 'idle';
  const chSel = d => d.channels < 2 || `mic:${d.id}` !== cur ? '' : `<select class="field chsel" data-channel title="Which input of this interface to listen to (e.g. the lead vocal from the desk)" ${busy ? 'disabled' : ''}>
      <option value="">Mix of all inputs</option>${Array.from({ length: d.channels }, (_, c) => `<option value="${c}" ${S.input.channel === c ? 'selected' : ''}>Input ${c + 1} only</option>`).join('')}</select>`;
  const tile = (key, kind, icon, name, removable, extra = '') => `
    <div class="tile ${key === cur ? 'sel' : ''} ${key === cur && busy ? 'busy' : ''}" data-key="${esc(key)}" tabindex="0" role="button" aria-label="${esc(kind)} ${esc(name)}">
      <div class="top">${ic(icon, 'sm')}${kind}<span class="state">${key === cur ? (busy ? (S.audio.mode === 'record' ? 'REC' : 'LISTENING') : 'ACTIVE') : ''}</span></div>
      <div class="name" title="${esc(name)}">${esc(name)}</div>${extra}
      <div class="vu"><i></i></div>
      ${removable ? `<button class="mini x btn plain icon" data-rm-input title="Remove">${ic('x', 'sm')}</button>` : ''}
    </div>`;
  if (document.activeElement?.matches?.('.chsel')) return;
  $('#inputs').innerHTML = S.devices.map(d => tile(`mic:${d.id}`, d.channels > 2 ? `${d.channels} INPUTS` : 'AUDIO IN', 'mic', d.name, false, chSel(d))).join('')
    + S.files.map(f => tile(`file:${f}`, 'AUDIO FILE', 'file', base(f), true)).join('')
    + `<button class="tile add" data-do="addinput">${ic('plus')}Audio file<span style="color:var(--label-3);font-size:11px">Demo without a band</span></button>`;
}

function renderLive() {
  if (!S) return;
  renderAIPage();
  const on = LV.mode && LV.mode !== 'idle';
  const level = on ? Math.max(0, Math.min(100, (LV.level_db + 60) / 60 * 100)) : 0;
  $$('#inputs .tile[data-key]').forEach(t => {
    const mine = t.dataset.key === LV.input;
    t.querySelector('.vu i').style.width = (mine ? level : 0) + '%';
    t.classList.toggle('clip', mine && on && !!LV.clip);
  });

  const listening = S.audio.mode === 'listen', rec = S.audio.mode === 'record';
  const f = LV.mode === 'listen' && LV.status === 'following';
  const lsong = LV.lyric_song && song(LV.lyric_song);
  const btn = $('#listenBtn');
  btn.classList.toggle('on', listening); btn.classList.toggle('rec', rec);
  $('#listenLabel').textContent = rec ? `Recording ${mmss(LV.rec_t || 0)}` : listening ? 'Listening' : 'Listen';

  let state = 'idle', text = 'Idle', title = '', why = 'Press Listen and play music.';
  if (rec) { state = 'rec'; text = 'Recording'; title = song(S.audio.song)?.title || ''; why = `${mmss(LV.rec_t || 0)} recorded · ${LV.n_cues || 0} slide cues`; }
  else if (listening && LV.mode === 'listen') {
    if (f) { state = 'following'; text = 'Following the music'; title = LV.title; why = `Music match ${Math.round(LV.match * 100)}% · ${LV.shift ? `key ${LV.shift > 0 ? '+' : ''}${LV.shift}` : 'same key'}`; }
    else if (lsong) { state = 'following'; text = 'Following the lyrics'; title = lsong.title;
      why = `Slide ${(LV.lyric_slide ?? 0) + 1} by the words being sung${LV.confidence != null ? ` · ${Math.round(LV.confidence * 100)}% sure` : ''}`; }
    else { state = LV.status || 'waiting'; text = AI_STATUS[LV.status] || 'Listening'; why = LV.expect && song(LV.expect) ? `Expecting “${song(LV.expect).title}” next` : 'Play or sing a song from the playlist'; }
  } else if (listening) { state = 'waiting'; text = 'Starting…'; }
  const pill = $('#aiPill');
  pill.className = 'pill ' + (state === 'following' ? 'ok' : state === 'rec' ? 'warn' : listening ? 'ai' : '');
  $('#aiPillText').textContent = rec ? 'Recording' : listening ? (f || lsong ? `Following · ${title}` : text) : 'AI idle';

  const hero = $('#aiState');
  if (!hero) return;
  hero.className = 'state ' + state;
  $('#aiStateText').textContent = text;
  $('#aiSong').textContent = title;
  $('#aiWhy').textContent = why;
  $('#aiKey').textContent = f ? (LV.live_key ? `${LV.live_key} (${LV.shift >= 0 ? '+' : ''}${LV.shift} st)` : (LV.shift === 0 ? 'Same as recording' : `${LV.shift > 0 ? '+' : ''}${LV.shift} semitones`)) : (listening && LV.live_key ? LV.live_key : '–');
  $('#aiPos').textContent = f ? `${mmss(LV.pos)} / ${mmss(LV.dur)}` : (listening && LV.tempo ? `${LV.tempo} BPM` : '–');
  $('#aiPosBar').style.width = f && LV.dur ? 100 * LV.pos / LV.dur + '%' : '0';
  $('#aiMatch').textContent = f ? Math.round(LV.match * 100) + '%' : '–';
  $('#aiMatchBar').style.width = f ? Math.max(0, LV.match * 100) + '%' : '0';
  $('#aiMatchBar').style.background = f && LV.match < 0.6 ? 'var(--orange)' : 'var(--accent)';
  $('#aiModel').textContent = !S.ai.lyrics ? 'Off' : (({ loading: 'Loading…', ready: 'Ready', error: 'Failed', off: 'Off' })[LV.lyrics] || S.ai.model)
    + (LV.lyrics === 'ready' && LV.asr_ms ? ` · ${LV.asr_ms} ms` : '');
  $('#aiModel').style.color = LV.asr_ms > 1000 ? 'var(--orange)' : '';
  $('#aiHeard').textContent = LV.heard || (listening && S.ai.lyrics ? '…' : '—');
  const ri = $('#recInfo'); if (ri) ri.textContent = rec ? `${mmss(LV.rec_t || 0)} · ${LV.n_cues || 0} cues` : '';
  renderSongBar(); syncPadAuto();
}

function tick() {
  if (!S) return;
  const now = Date.now() / 1000 - ((S._skew ??= Date.now() / 1000 - S.now));
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $$('[data-clock]').forEach(el => {
    const t = S.timers.find(x => x.id === el.dataset.clock); if (!t) return;
    const left = t.running ? t.ends_at - now : t.left;
    el.textContent = mmss(left); el.classList.toggle('over', left < 0);
  });
}
setInterval(tick, 250);

// ---- toasts and sheets ----------------------------------------------------------------------
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

function ask({ title, message = '', value = '', placeholder = '', ok = 'OK', danger = false, input = true }) {
  return new Promise(resolve => {
    const d = $('#askDlg');
    $('#askTitle').textContent = title; $('#askMsg').textContent = message;
    $('#askBody').hidden = !input;
    $('#askInput').value = value; $('#askInput').placeholder = placeholder;
    $('#askOk').textContent = ok; $('#askOk').style.background = danger ? 'var(--red)' : '';
    d.returnValue = '';
    d.onclose = () => resolve(d.returnValue === 'ok' ? (input ? $('#askInput').value.trim() : true) : null);
    d.showModal();
    if (input) setTimeout(() => $('#askInput').select(), 30);
  });
}

async function pickFiles(kind) {
  if (pl) {
    if (kind === 'media') return pl.pickMedia();
    if (kind === 'audio') { const p = await pl.pickAudio(); return p ? [p] : []; }
    return pl.pickFiles({ title: 'Import songs', extensions: ['txt', 'xml'], multiple: true });
  }
  const p = await ask({ title: 'Full path of the file', message: 'In the desktop app this is a normal file picker.', placeholder: '/Users/…' });
  return p ? [p] : [];
}

// ---- song editor --------------------------------------------------------------------------------
function sectionNames(text) {
  return [...new Set(text.split('\n').map(l => l.trim().match(/^\[(.+)\]$/)).filter(Boolean).map(m => m[1].trim()))];
}
function renderArrangement() {
  const names = sectionNames($('#fText').value);
  $('#fSections').innerHTML = names.map(n => `<button type="button" class="chip ghost" data-add-sec="${esc(n)}" style="--c:${groupColor(n)}">${ic('plus')}${esc(n)}</button>`).join('')
    || '<span class="none">Add [Section] names in the lyrics to arrange them</span>';
  $('#fArrangement').innerHTML = arrangement.map((n, i) => `<button type="button" class="chip" data-rm-sec="${i}" style="--c:${groupColor(n)}" title="Remove">${esc(n)}${ic('x')}</button>`).join('')
    || '<span class="none">Default order</span>';
}
function openSongEditor(s) {
  editing = s ? s.id : null;
  $('#songDlgTitle').textContent = s ? 'Edit Song' : 'New Song';
  $('#fTitle').value = s?.title || ''; $('#fArtist').value = s?.artist || ''; $('#fCcli').value = s?.ccli || '';
  $('#fKey').value = s?.key || ''; $('#fBpm').value = s?.bpm || ''; $('#fText').value = s?.text || '';
  arrangement = [...(s?.arrangement || [])];
  renderArrangement();
  $('#songDlg').returnValue = '';
  $('#songDlg').showModal();
}
$('#fText').addEventListener('input', renderArrangement);
$('#fSections').onclick = e => { const b = e.target.closest('[data-add-sec]'); if (b) { arrangement.push(b.dataset.addSec); renderArrangement(); } };
$('#fArrangement').onclick = e => { const b = e.target.closest('[data-rm-sec]'); if (b) { arrangement.splice(Number(b.dataset.rmSec), 1); renderArrangement(); } };
$('#songDlg').addEventListener('close', () => {
  if ($('#songDlg').returnValue !== 'save' || !$('#fTitle').value.trim()) return;
  send({ type: 'song_save', id: editing, title: $('#fTitle').value, artist: $('#fArtist').value, text: $('#fText').value,
    arrangement, ccli: $('#fCcli').value, key: $('#fKey').value, bpm: $('#fBpm').value });
  if (!editing) pendingSelectTitle = $('#fTitle').value.trim();
});
let pendingSelectTitle = null;

// ---- screens -----------------------------------------------------------------------------------------
async function screensHtml() {
  const displays = pl ? await pl.displays().catch(() => []) : [];
  const open = pl ? await pl.outputs().catch(() => []) : [];
  const row = (kind, label, desc) => {
    const saved = store.get('display.' + kind, null);
    return `<div class="outrow"><span class="t">${ic(kind === 'audience' ? 'display' : 'music')}${label}<span class="sub" style="color:var(--label-3);font-weight:400">${desc}</span></span>
      <button class="btn sm ${open.includes(kind) ? 'on' : ''}" data-out="${kind}">${open.includes(kind) ? 'Close' : 'Open'}</button>
      ${pl ? `<select class="field" data-out-display="${kind}"><option value="">Automatic</option>${displays.map(d =>
        `<option value="${d.index}" ${saved === d.index ? 'selected' : ''}>${esc(d.name)} · ${d.width}×${d.height}${d.primary ? ' (this screen, window)' : ' (fullscreen)'}</option>`).join('')}</select>` : ''}</div>`;
  };
  return row('audience', 'Audience', 'lyrics, media, messages') + row('stage', 'Stage', 'for the band')
    + `<p style="color:var(--label-3);font-size:11.5px;margin:4px 2px 0">${pl ? `${displays.length} display${displays.length === 1 ? '' : 's'} connected. On a second screen the output opens fullscreen.` : 'Outputs open as browser windows.'}</p>`;
}
async function toggleOutput(kind) {
  if (!pl) { window.open('/' + kind, kind, 'width=960,height=540'); return; }
  const open = await pl.outputs();
  if (open.includes(kind)) await pl.closeOutput(kind);
  else { const d = store.get('display.' + kind, null); await pl.openOutput(kind, d === null ? undefined : d); }
}
async function showScreensPopover() {
  const pop = $('#popover');
  if (!pop.hidden) { pop.hidden = true; return; }
  const r = $('#screensBtn').getBoundingClientRect();
  pop.style.top = r.bottom + 8 + 'px'; pop.style.left = Math.min(window.innerWidth - 345, r.left - 120) + 'px';
  pop.innerHTML = `<h4>Screens</h4>${await screensHtml()}`;
  pop.hidden = false;
}
async function refreshScreens(container) { container.innerHTML = (container.id === 'popover' ? '<h4>Screens</h4>' : '<h3>Screens</h3>') + await screensHtml(); }

// ---- settings ----------------------------------------------------------------------------------------
let setPane = 'screens';
async function renderSettings() {
  $$('#setNav .row').forEach(r => r.classList.toggle('sel', r.dataset.v === setPane));
  const p = $('#setPane');
  if (setPane === 'screens') return refreshScreens(p);
  if (setPane === 'ai') p.innerHTML = `<h3>AI</h3>
    <div class="panel">
      <div class="prow"><span>Music match</span><input type="checkbox" class="switch" data-ai="music" ${S.ai.music ? 'checked' : ''}></div>
      <div class="prow"><span>Lyrics (speech model)</span><input type="checkbox" class="switch" data-ai="lyrics" ${S.ai.lyrics ? 'checked' : ''}></div>
      <div class="prow"><span>Model</span><select class="field" style="width:170px" data-ai-model>${[['tiny.en', 'Fast (tiny, 75 MB)'], ['base.en', 'Balanced (base, 140 MB)'], ['small.en', 'Accurate (small, 460 MB)'], ...(S.ai.custom || []).map(m => [m, `Trained: ${m}`])]
        .map(([v, n]) => `<option value="${v}" ${S.ai.model === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="prow"><span>Audio devices</span><button class="btn sm" data-do="devices">Refresh</button></div></div>
    <p>The speech model downloads once, the first time you listen with Lyrics on, then runs on this Mac with no internet.</p>
    <p>Every listening session is saved to <code>${esc(S.library_path || '')}/sessions</code>: what the AI decided and what you corrected. That is training data for a better model later.</p>`;
  if (setPane === 'remote') p.innerHTML = `<h3>Remote control</h3>
    <div class="panel"><div class="prow"><span>iPad and phone remote<div class="sub">Run the show from any tablet or phone on the same Wi-Fi</div></span><input type="checkbox" class="switch" data-remote ${S.remote.enabled ? 'checked' : ''}></div>
      ${S.remote.enabled ? `<div class="prow col"><span>On the iPad, open Safari and go to</span>${(S.remote_urls || []).map(u => `<code class="big-url">${esc(u)}</code>`).join('')}</div>
      <div class="prow"><span>PIN</span><span class="pin">${esc(S.remote.pin)}</span><button class="btn sm" data-do="renewpin" title="Every connected iPad and phone has to enter the new PIN">New PIN</button></div>` : ''}</div>
    <p>Then tap Share › Add to Home Screen, so it opens fullscreen like an app. The remote can run slides, Take, modes, Listen, messages, timers, looks and blackout. It cannot change songs, media or settings.</p>
    <div class="panel"><div class="prow"><span>OSC over the network<div class="sub">Companion, Stream Deck, TouchOSC, QLab</div></span><input type="checkbox" class="switch" data-osc ${S.osc.enabled ? 'checked' : ''}></div>
      <div class="prow"><span>UDP port</span><input class="field" style="width:90px" type="number" id="oscPort" value="${S.osc.port}" min="1024" max="65535"></div></div>
    <p>OSC addresses: <code>/pl/next</code> <code>/pl/prev</code> <code>/pl/take</code> <code>/pl/black</code> <code>/pl/clear/all</code> <code>/pl/clear/slide</code> <code>/pl/mode/auto</code> <code>/pl/slide 3</code> <code>/pl/look/Warm</code> <code>/pl/listen/start</code> <code>/pl/timer/&lt;id&gt;/start</code></p>
    <p>HTTP on this Mac (Stream Deck “Website” action): <code>${location.origin}/api/next</code>, <code>/api/prev</code>, <code>/api/take</code>, <code>/api/clear/all</code>, <code>/api/look/Warm</code>, <code>/api/status</code>.</p>`;
  if (setPane === 'keys') p.innerHTML = `<h3>Keyboard shortcuts</h3><div class="kbd">${[
    ['→  or  Space', 'Next slide'], ['←', 'Previous slide'], ['Return', 'Take (Preview to Program)'], ['1 – 9', 'Slide 1–9 of the open song'],
    ['Esc', 'Clear the lyrics'], ['⇧ Esc', 'Clear everything'], ['B', 'Fade to black'], ['L', 'Logo'], ['M', 'Stop media'], ['P', 'Toggle drone pad'], ['⇧ P', 'Toggle Auto Pad'],
    ['⌘ L', 'Listen / stop'], ['⌘ N', 'New song'], ['⌘ F', 'Search'], ['⌘ K', 'Command palette'], ['⌘ 1 – 5', 'Inspector tabs'], ['⇧ 1 – 5', 'Pages: Media, Show, Lights, AI, Screens'], ['⌘ \\', 'Sidebar'], ['⌘ ,', 'Settings']]
    .map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>`;
  if (setPane === 'about') p.innerHTML = `<div style="text-align:center;padding:20px 0"><img src="/ui/logo.png" alt="Project Live" style="max-width:300px;width:80%">
    <p style="margin-top:14px">Version ${esc(S.version)}</p><p>Presentation software that follows the band: it hears the song, follows the words and the music, runs the slides and the lights.</p>
    <p style="font-size:11.5px">Library: <code>${esc(S.library_path || '')}</code></p></div>`;
}
function openSettings(pane) { setPane = pane || setPane; renderSettings(); $('#settingsDlg').showModal(); }
