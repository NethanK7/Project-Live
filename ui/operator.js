import { connect } from '/ui/ws.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = t => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const base = p => p.split('/').pop();
const COLORS = ['#4c9aff', '#ff7a1a', '#3ecf8e', '#c77dff', '#f5b942', '#ff6b9a'];
const MODE_HINT = {
  manual: 'You run the slides. The AI only reports.',
  assist: 'The AI loads Preview. You press Take.',
  auto: 'The AI runs the slides. You can still click.',
};
const STATUS = { waiting: 'Waiting for music…', identifying: 'Identifying…', following: 'Following' };

let S = null, L = { mode: 'idle' }, selected = null, lastLive = null, lastExpect = null, editing = null;
let clickMode = 'live';
try { clickMode = localStorage.getItem('clickMode') || 'live'; } catch (e) { /* storage unavailable */ }
if (window.pl) document.body.classList.add('electron');

const send = connect(msg => {
  if (msg.type === 'state') { S = msg; onState(); }
  else if (msg.type === 'live') { L = msg; renderLive(); }
}, ok => $('#conn').classList.toggle('ok', ok));

const song = id => S.songs.find(s => s.id === id);
const inputKey = i => i.source === 'file' ? `file:${i.path}` : `mic:${i.device}`;
const inputName = i => i.source === 'file' ? base(i.path) : (S.devices.find(d => d.id === i.device) || { name: 'Microphone' }).name;

function onState() {
  if (S.live.song && S.live.song !== lastLive) selected = S.live.song;   // follow what goes on air
  lastLive = S.live.song;
  if (!song(selected)) selected = S.setlist[0] || (S.songs[0] ? S.songs[0].id : null);
  if (S.audio.mode === 'idle' && L.mode !== 'monitor') L = { mode: 'idle' };
  renderSetlist(); renderSongs(); renderGrid(); renderMixer(); renderRight(); renderInputs(); renderLog(); renderLive();
}

// ---- left ------------------------------------------------------------------
function renderSetlist() {
  $('#clearSet').hidden = !S.setlist.length;
  $('#setlist').innerHTML = S.setlist.map((id, n) => {
    const s = song(id); if (!s) return '';
    const next = L.mode === 'listen' && L.expect === id && S.live.song !== id;
    return `<li data-id="${esc(id)}" data-n="${n}" class="${id === selected ? 'sel' : ''}">
      <span class="num">${n + 1}</span><span class="t">${esc(s.title)}</span>
      ${S.live.song === id ? '<span class="badge onair">LIVE</span>' : next ? '<span class="badge next">next</span>'
        : s.learned ? '' : '<span class="badge todo" title="Record this song so the app can recognise it">record it</span>'}
      <span class="tools"><button data-act="up" title="Move up" aria-label="Move up">↑</button><button data-act="down" title="Move down" aria-label="Move down">↓</button><button data-act="del" title="Remove from setlist" aria-label="Remove from setlist">×</button></span>
    </li>`;
  }).join('') || '<li class="empty">Add today’s songs with the + buttons below. The app then listens only for these.</li>';
}

function renderSongs() {
  $('#songs').innerHTML = S.songs.map(s => `
    <li data-id="${esc(s.id)}" class="${s.id === selected ? 'sel' : ''}">
      <span class="t">${esc(s.title)}</span>
      ${S.live.song === s.id ? '<span class="badge onair">LIVE</span>'
        : `<span class="badge ${s.learned ? 'learned' : ''}">${s.learned ? 'learned' : 'not learned'}</span>`}
      <span class="a">${esc(s.artist || ' ')}</span>
      <button class="add" data-add="${esc(s.id)}" title="Add to setlist" aria-label="Add ${esc(s.title)} to setlist">+</button>
    </li>`).join('') || '<li class="empty">No songs yet</li>';
}

// ---- centre ----------------------------------------------------------------
function renderGrid() {
  const s = song(selected);
  if (!s) { $('#songHead').innerHTML = ''; $('#grid').innerHTML = '<div class="empty">Add a song to begin.</div>'; return; }
  $('#songHead').innerHTML = `<h1>${esc(s.title)}</h1><span class="a">${esc(s.artist)}</span>
    <button id="editSong">Edit</button><button id="delSong" class="danger">Delete</button>`;
  const cues = {};
  s.cues.forEach(c => (cues[c.slide] = cues[c.slide] || []).push(mmss(c.t)));
  const kind = n => n.replace(/\s*\d+$/, '');
  const names = [...new Set(s.sections.map(x => kind(x.name)))];
  const P = S.preview;
  $('#grid').innerHTML = s.sections.map(sec => `
    <div class="secName" style="--c:${COLORS[names.indexOf(kind(sec.name)) % COLORS.length]}">${esc(sec.name)}</div>
    <div class="slides">${sec.slides.map(sl => {
      const live = S.live.song === s.id && S.live.slide === sl.i;
      const pre = !live && P && P.song === s.id && P.slide === sl.i;
      return `<div class="slide ${live ? 'live' : ''} ${pre ? 'pre' : ''}" data-i="${sl.i}" tabindex="0" role="button"
        aria-label="Slide ${sl.i + 1}${live ? ', on Program' : pre ? ', in Preview' : ''}">${esc(sl.text)}
        <span class="n">${sl.i + 1}</span>${cues[sl.i] ? `<span class="cue">${cues[sl.i].join(' · ')}</span>` : ''}
        ${live ? '<span class="tag">PGM</span>' : pre ? `<span class="tag">${P.by === 'ai' ? 'AI · PRE' : 'PRE'}</span>` : ''}</div>`;
    }).join('')}</div>`).join('') || '<div class="empty">This song has no slides. Click Edit to add lyrics.</div>';
}

function renderMixer() {
  const P = S.preview, po = S.preview_output, o = S.output;
  $('#preInfo').textContent = P ? `${P.by === 'ai' ? 'AI suggests · ' : ''}${po.title} · ${P.slide + 1}` : 'empty';
  $('#pgmInfo').textContent = S.blank === 'black' ? 'BLACK' : S.logo ? 'LOGO' : S.blank === 'clear' ? 'lyrics hidden'
    : o.title ? `${o.title} · ${o.section}` : 'empty';
  $('#take').disabled = !P;
  $('#clear').classList.toggle('on', S.blank === 'clear');
  $('#black').classList.toggle('on', S.blank === 'black');
  $('#logo').classList.toggle('on', S.logo);
  document.querySelectorAll('#mode button').forEach(b => b.classList.toggle('sel', b.dataset.mode === S.mode));
  document.querySelectorAll('#clickMode button').forEach(b => b.classList.toggle('sel', b.dataset.click === clickMode));
  $('#modeHint').textContent = MODE_HINT[S.mode];
}

// ---- right -----------------------------------------------------------------
function renderRight() {
  for (const [id, key] of [['#lookBg', 'bg'], ['#lookAlign', 'align'], ['#lookSize', 'size']])
    document.querySelectorAll(`${id} button`).forEach(b => b.classList.toggle('sel', b.dataset.v === S.look[key]));
  if (document.activeElement !== $('#msgText')) $('#msgText').value = S.message.text;
  $('#msgShow').textContent = S.message.on ? 'Hide' : 'Show';
  $('#msgShow').classList.toggle('on', S.message.on);

  const a = S.audio.mode, s = song(selected);
  $('#record').textContent = a === 'record' ? '■ Stop and save' : '● Record';
  $('#record').classList.toggle('on', a === 'record');
  $('#record').disabled = a === 'listen' || !s;
  $('#listen').textContent = a === 'listen' ? '■ Stop listening' : 'Start listening';
  $('#listen').classList.toggle('on', a === 'listen');
  $('#listen').disabled = a === 'record';
  $('#listenHint').textContent = `from ${inputName(S.input)}`;
  $('#teachHint').innerHTML = !s ? 'Select a song first.'
    : a === 'record' ? `Recording <b>${esc(song(S.audio.song)?.title || '')}</b>. Click each slide at the moment it is sung.`
    : s.learned ? `<b>${esc(s.title)}</b> is learned: ${mmss(s.duration)} of audio, ${s.cues.length} slide cues. <a href="#" id="forget" style="color:var(--rec)">Forget</a>`
    : `Press Record, play <b>${esc(s.title)}</b>, and click each slide as it is sung.`;
}

function renderLog() {
  $('#log').innerHTML = S.log.map(e => `<li class="${e.kind}"><time>${e.t}</time><span>${esc(e.text)}</span></li>`).join('');
}

// ---- inputs row ------------------------------------------------------------
function renderInputs() {
  const cur = inputKey(S.input), busy = S.audio.mode !== 'idle';
  const tile = (key, kind, name, removable) => `
    <div class="tile ${key === cur ? 'sel' : ''} ${key === cur && busy ? 'busy' : ''}" data-key="${esc(key)}" tabindex="0" role="button"
         aria-label="${esc(kind)} input ${esc(name)}${key === cur ? ', selected' : ''}">
      <div class="kind"><span>${kind}</span><b>${key === cur ? (busy ? (S.audio.mode === 'record' ? 'REC' : 'AI LISTENING') : 'SELECTED') : ''}</b></div>
      <div class="name" title="${esc(name)}">${esc(name)}</div>
      <div class="meter"><i></i></div>
      ${removable ? '<button class="x" data-remove="1" title="Remove this input" aria-label="Remove this input">×</button>' : ''}
    </div>`;
  $('#inputs').innerHTML =
    S.devices.map(d => tile(`mic:${d.id}`, 'Audio in', d.name, false)).join('')
    + S.files.map(f => tile(`file:${f}`, 'Audio file', base(f), true)).join('')
    + '<div class="tile addTile" id="addInput" tabindex="0" role="button">+ Add audio file<br>(demo without a band)</div>';
}

// ---- live data (several times a second) --------------------------------------
function renderLive() {
  if (!S) return;
  const level = L.mode && L.mode !== 'idle' ? Math.max(0, Math.min(100, (L.level_db + 60) / 60 * 100)) : 0;
  document.querySelectorAll('#inputs .tile[data-key]').forEach(t => {
    t.querySelector('.meter i').style.width = (t.dataset.key === L.input ? level : 0) + '%';
  });
  $('#recInfo').textContent = L.mode === 'record' ? `${mmss(L.rec_t)} · ${L.n_cues} cue${L.n_cues === 1 ? '' : 's'}` : '';

  const listening = L.mode === 'listen', f = listening && L.status === 'following';
  if ((L.expect || null) !== lastExpect) { lastExpect = L.expect || null; renderSetlist(); }
  const exp = listening && !f && L.expect && song(L.expect) ? ` Expecting “${song(L.expect).title}”.` : '';
  $('#status').textContent = L.mode === 'record' ? 'Recording' : listening ? 'AI: ' + (STATUS[L.status] || L.status) + exp : 'AI idle';
  $('#aiDot').className = 'dot ' + (L.mode === 'record' ? 'recording' : listening ? L.status : '');
  $('#aiSong').textContent = f ? L.title : '–';
  $('#aiKey').textContent = f ? (L.shift === 0 ? 'same' : `${L.shift > 0 ? '+' : ''}${L.shift} semitones`) : '–';
  $('#aiPos').textContent = f ? `${mmss(L.pos)} / ${mmss(L.dur)}` : '–';
  $('#posBar').style.width = f && L.dur ? 100 * L.pos / L.dur + '%' : '0';
  $('#aiMatch').textContent = f ? Math.round(L.match * 100) + '%' : '–';
  $('#matchBar').style.width = f ? Math.max(0, L.match * 100) + '%' : '0';
  $('#matchBar').style.background = f && L.match < 0.6 ? 'var(--warn)' : 'var(--ai)';
}

// ---- actions ---------------------------------------------------------------
function openEditor(s) {
  editing = s ? s.id : null;
  $('#edTitle').textContent = s ? 'Edit song' : 'New song';
  $('#edName').value = s ? s.title : ''; $('#edArtist').value = s ? s.artist : ''; $('#edText').value = s ? s.text : '';
  $('#editor').showModal();
}
const activate = el => e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches(el)) { e.preventDefault(); e.stopPropagation(); e.target.click(); } };

$('#setlist').onclick = e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const act = e.target.dataset.act, n = Number(li.dataset.n), list = [...S.setlist];
  if (!act) { selected = li.dataset.id; return onState(); }
  if (act === 'del') list.splice(n, 1);
  else { const m = n + (act === 'up' ? -1 : 1); if (m < 0 || m >= list.length) return; [list[n], list[m]] = [list[m], list[n]]; }
  send({ type: 'setlist', songs: list });
};
$('#clearSet').onclick = () => send({ type: 'setlist', songs: [] });
$('#songs').onclick = e => {
  if (e.target.dataset.add) return send({ type: 'setlist', songs: [...S.setlist, e.target.dataset.add] });
  const li = e.target.closest('li[data-id]'); if (li) { selected = li.dataset.id; onState(); }
};
$('#grid').onclick = e => {
  const el = e.target.closest('.slide'); if (!el) return;
  send({ type: clickMode === 'preview' ? 'preview' : 'go', song: selected, slide: Number(el.dataset.i) });
};
$('#grid').ondblclick = e => { const el = e.target.closest('.slide'); if (el) send({ type: 'go', song: selected, slide: Number(el.dataset.i) }); };
$('#grid').onkeydown = activate('.slide');
$('#songHead').onclick = e => {
  if (e.target.id === 'editSong') openEditor(song(selected));
  if (e.target.id === 'delSong' && confirm(`Delete “${song(selected).title}” and its recording?`)) send({ type: 'song_delete', id: selected });
};
$('#teachHint').onclick = e => { if (e.target.id === 'forget') { e.preventDefault(); if (confirm('Forget the recording and cues of this song?')) send({ type: 'forget', song: selected }); } };
$('#newSong').onclick = () => openEditor(null);
$('#editor').onclose = () => {
  if ($('#editor').returnValue === 'save' && $('#edName').value.trim())
    send({ type: 'song_save', id: editing, title: $('#edName').value, artist: $('#edArtist').value, text: $('#edText').value });
};

$('#take').onclick = () => send({ type: 'take' });
$('#prev').onclick = () => send({ type: 'step', delta: -1 });
$('#next').onclick = () => send({ type: 'step', delta: 1 });
$('#clear').onclick = () => send({ type: 'blank', value: 'clear' });
$('#black').onclick = () => send({ type: 'blank', value: 'black' });
$('#logo').onclick = () => send({ type: 'logo', on: !S.logo });
$('#mode').onclick = e => { if (e.target.dataset.mode) send({ type: 'mode', value: e.target.dataset.mode }); };
$('#clickMode').onclick = e => {
  if (!e.target.dataset.click) return;
  clickMode = e.target.dataset.click;
  try { localStorage.setItem('clickMode', clickMode); } catch (err) { /* storage unavailable */ }
  renderMixer();
};
for (const [id, key] of [['#lookBg', 'bg'], ['#lookAlign', 'align'], ['#lookSize', 'size']])
  $(id).onclick = e => { if (e.target.dataset.v) send({ type: 'look', key, value: e.target.dataset.v }); };
$('#msgShow').onclick = () => send({ type: 'message', text: $('#msgText').value, on: !S.message.on });
$('#msgText').onchange = () => send({ type: 'message', text: $('#msgText').value });
$('#msgText').onkeydown = e => { if (e.key === 'Enter') send({ type: 'message', text: $('#msgText').value, on: true }); };

$('#inputs').onclick = async e => {
  if (e.target.closest('#addInput')) {
    const p = window.pl ? await window.pl.pickAudio() : prompt('Full path of an audio file (wav, mp3, m4a):', '');
    if (p) send({ type: 'input_add', path: p.trim() });
    return;
  }
  const t = e.target.closest('.tile[data-key]'); if (!t) return;
  const key = t.dataset.key, file = key.startsWith('file:');
  if (e.target.dataset.remove) return send({ type: 'input_remove', path: key.slice(5) });
  send(file ? { type: 'input_select', source: 'file', path: key.slice(5) }
            : { type: 'input_select', source: 'mic', device: Number(key.slice(4)) });
};
$('#inputs').onkeydown = activate('.tile');

$('#record').onclick = () => send(S.audio.mode === 'record' ? { type: 'audio_stop' } : { type: 'record_start', song: selected });
$('#listen').onclick = () => send(S.audio.mode === 'listen' ? { type: 'audio_stop' } : { type: 'listen_start' });
const openOut = kind => window.pl ? window.pl.openOutput(kind) : window.open('/' + kind, kind, 'width=960,height=540');
$('#openAudience').onclick = () => openOut('audience');
$('#openStage').onclick = () => openOut('stage');

document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === ' ' || k === 'Enter') { e.preventDefault(); send({ type: 'take' }); }
  else if (k === 'ArrowRight') { e.preventDefault(); send({ type: 'step', delta: 1 }); }
  else if (k === 'ArrowLeft') { e.preventDefault(); send({ type: 'step', delta: -1 }); }
  else if (k === 'Escape') send({ type: 'blank', value: 'clear' });
  else if (k === 'b' || k === 'B') send({ type: 'blank', value: 'black' });
  else if (k === 'l' || k === 'L') send({ type: 'logo', on: !S.logo });
});
