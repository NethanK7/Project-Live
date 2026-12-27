// AI: Listen (follow the band), Teach (learn a song's music), the slide modes, and a dashboard
// that shows what the AI hears and why it moved a slide. Turned off, the app is a manual presenter.
import { app } from '/framework/core.js';
import { esc, ic, mmss, panel, prop, seg, select, toggle } from '/framework/kit.js';

const send = c => app.send(c);
const feed = [];                                   // the last lines the speech model heard
const STATUS = { waiting: 'Waiting for music', identifying: 'Identifying…', following: 'Following' };
const MODELS = () => [['tiny.en', 'Fast · tiny'], ['base.en', 'Balanced · base'], ['small.en', 'Accurate · small'], ...(app.S.ai.custom || []).map(m => [m, `Trained: ${m}`])];

const listening = () => app.S.audio.mode === 'listen';
const recording = () => app.S.audio.mode === 'record';
const toggleListen = () => send(listening() ? { type: 'audio_stop' } : { type: 'listen_start' });

// What the AI is doing, in words: { state, text, title, why }.
function status() {
  const { S, LV } = app;
  if (recording()) return { state: 'rec', text: 'Recording', title: app.song(S.audio.song)?.title || '', why: `${mmss(LV.rec_t || 0)} recorded · ${LV.n_cues || 0} slide cues` };
  if (!listening()) return { state: 'idle', text: 'Idle', title: '', why: 'Press Listen and play or sing a song.' };
  if (LV.mode !== 'listen') return { state: 'waiting', text: 'Starting…', title: '', why: '' };
  if (LV.status === 'following') return { state: 'following', text: 'Following the music', title: LV.title,
    why: `Music match ${Math.round(LV.match * 100)}% · ${LV.shift ? `key ${LV.shift > 0 ? '+' : ''}${LV.shift}` : 'same key'}` };
  const ls = app.song(LV.lyric_song);
  if (ls) return { state: 'following', text: 'Following the words', title: ls.title,
    why: `Slide ${(LV.lyric_slide ?? 0) + 1} from the words being sung${LV.confidence != null ? ` · ${Math.round(LV.confidence * 100)}% sure` : ''}` };
  return { state: 'waiting', text: STATUS[LV.status] || 'Listening', title: '', why: app.song(LV.expect) ? `Expecting “${app.song(LV.expect).title}” next` : 'Play or sing a song from the playlist' };
}

function render() {
  const { S, LV } = app, st = status(), following = LV.mode === 'listen' && LV.status === 'following';
  const s = app.song(S.live.song), i = S.live.slide;
  const sure = LV.mode === 'listen' ? (following ? LV.match : LV.confidence) : null;
  const on = LV.mode && LV.mode !== 'idle', db = on && LV.level_db != null ? LV.level_db : null;
  const lvl = db == null ? 0 : Math.max(0, Math.min(100, (db + 60) / 60 * 100));
  const model = !S.ai.lyrics ? 'Off' : ({ loading: 'Loading…', ready: 'Ready', error: 'Failed', off: 'Off' }[LV.lyrics] || S.ai.model) + (LV.lyrics === 'ready' && LV.asr_ms ? ` · ${LV.asr_ms} ms` : '');
  return `<div class="split two">
    <div class="main-scroll"><div class="ai-page">
      <section class="now">
        <div><span class="label">${s && i != null ? `On Program · slide ${i + 1} of ${s.n_slides}` : 'Nothing on Program'}</span>
          <h2>${esc(s?.title || app.song(LV.lyric_song)?.title || '—')}</h2>
          <p class="cur">${esc(s && i != null ? app.slideText(s, i) : '')}</p>
          ${s && i != null && app.slideText(s, i + 1) ? `<p class="nxt">Next: ${esc(app.slideText(s, i + 1))}</p>` : ''}</div>
        <div class="ring" style="--p:${sure == null ? 0 : Math.round(sure * 100)}"><div><b>${sure == null ? '–' : Math.round(sure * 100) + '%'}</b><span>sure</span></div></div>
      </section>
      <div class="level"><span>Input</span><div class="meter"><i style="width:${100 - lvl}%"></i></div><span>${db == null ? '– dB' : `${Math.round(db)} dB`}</span></div>
      ${panel('What the AI hears', `<ol class="feed">${feed.map(h => `<li><time>${h.t}</time><span>${esc(h.text)}</span></li>`).join('')
        || `<li><time>—</time><span>${listening() ? 'Listening…' : 'Press Listen and play or sing a song'}</span></li>`}</ol>`)}
    </div></div>
    <aside class="side right"><div class="scroll">
      <section class="ai-status ${st.state}">
        <div class="state"><span class="dot"></span>${esc(st.text)}</div>
        <h3>${esc(st.title)}</h3><p>${esc(st.why)}</p>
        <dl><div><dt>Key</dt><dd>${following ? esc(LV.live_key || (LV.shift === 0 ? 'Same as recording' : `${LV.shift > 0 ? '+' : ''}${LV.shift} semitones`)) : esc(listening() && LV.live_key ? LV.live_key : '–')}</dd></div>
          <div><dt>Speech model</dt><dd class="${LV.asr_ms > 1000 ? 'slow' : ''}">${esc(model)}</dd></div>
          <div><dt>Position</dt><dd>${following ? `${mmss(LV.pos)} / ${mmss(LV.dur)}` : listening() && LV.tempo ? `${LV.tempo} BPM` : '–'}</dd><div class="bar"><i style="width:${following && LV.dur ? 100 * LV.pos / LV.dur : 0}%"></i></div></div>
          <div><dt>Match</dt><dd>${following ? Math.round(LV.match * 100) + '%' : '–'}</dd><div class="bar"><i style="width:${following ? Math.max(0, LV.match * 100) : 0}%;${following && LV.match < 0.6 ? 'background:var(--warn)' : ''}"></i></div></div></dl>
        <button type="button" class="btn big ${listening() ? 'on' : 'primary'}" data-act="ai.listen" ${recording() ? 'disabled' : ''}>${listening() ? 'Stop listening' : 'Start listening'}</button>
      </section>
      ${panel('Detectors', detectors())}
      ${panel('Teach', `<div class="stack"><p class="muted">${teachText()}</p></div>`)}
      ${panel('Activity', `<ul class="log">${S.log.map(e => `<li class="${e.kind}"><time>${e.t}</time><span>${esc(e.text)}</span></li>`).join('') || '<li>Nothing yet</li>'}</ul>`)}
    </div></aside></div>`;
}

const detectors = () => prop('Music match', toggle('ai.detector', app.S.ai.music, 'Music match', 'data-v="music"'), 'Songs you taught it')
  + prop('Lyrics', toggle('ai.detector', app.S.ai.lyrics, 'Lyrics', 'data-v="lyrics"'), 'Hears the words. No recording needed')
  + prop('Speech model', select('ai.model', MODELS(), app.S.ai.model));

function teachText() {
  if (recording()) return `Recording “${esc(app.song(app.S.audio.song)?.title)}”. Click each slide as it is sung, then stop.`;
  return 'Open a song on the Lyrics page and press Teach while the band plays it once. Then it is recognised from its music too.';
}

export default {
  id: 'ai', title: 'AI', icon: 'sparkle', order: 4, page: true, liveRender: ['live'],
  css: '/ui/modules/ai/ai.css',
  about: 'Listens to the band, finds the song and follows the slides.',
  render,
  slots: {
    'topbar.center': () => `<span class="label-sm">Slides</span>${seg('ai.mode', [['manual', 'Manual'], ['assist', 'Assist'], ['auto', 'Auto']], app.S.mode)}`,
    'topbar.right': () => {
      const rec = recording(), on = listening();
      return `<button type="button" class="btn listen ${on ? 'on' : ''} ${rec ? 'rec' : ''}" data-act="ai.listen" title="Follow the band (⌘L)">
        <span class="wave"><i></i><i></i><i></i><i></i></span>${rec ? `Recording ${mmss(app.LV.rec_t || 0)}` : on ? 'Listening' : 'Listen'}</button>`;
    },
    status: () => {
      const st = status();
      const cls = st.state === 'following' ? 'ok' : st.state === 'rec' ? 'warn' : listening() ? 'accent' : '';
      return `<button type="button" class="pill ${cls}" data-act="shell.page" data-v="ai" title="AI status"><span class="dot"></span>${esc(st.state === 'idle' ? 'AI idle' : st.title ? `${st.text} · ${st.title}` : st.text)}</button>`;
    },
    'lyrics.songActions': s => {
      const rec = recording() && app.S.audio.song === s.id;
      return `<button type="button" class="btn sm ${rec ? 'red' : ''}" data-act="ai.teach" data-v="${esc(s.id)}" ${listening() ? 'disabled' : ''} title="Record the band playing this song so the app learns its music">${ic('record', 'sm')}${rec ? 'Stop & save' : 'Teach'}</button>
        ${s.learned && !rec ? `<button type="button" class="btn sm ghost danger" data-act="ai.forget" data-v="${esc(s.id)}" title="Forget the recording">Forget</button>` : ''}`;
    },
    'lyrics.songNote': s => recording() && app.S.audio.song === s.id ? '<p class="rec-note">Recording: click each slide as it is sung, then press Stop & save.</p>' : '',
  },
  settings: { title: 'AI', icon: 'sparkle', render: () => `<h2>AI</h2><div class="group">${detectors()}</div>
    <p>The speech model downloads once, the first time you listen with Lyrics on, then runs on this Mac without the internet.</p>
    <p>Every listening session is saved to <code>${esc(app.S.library_path || '')}/sessions</code>: what the AI decided and what you corrected, as training data for a better model.</p>` },
  actions: {
    listen: toggleListen,
    mode: el => send({ type: 'mode', value: el.dataset.v }),
    detector: el => send({ type: 'ai', key: el.dataset.v, value: el.checked }),
    model: el => send({ type: 'ai', key: 'model', value: el.value }),
    teach: el => send(recording() ? { type: 'audio_stop' } : { type: 'record_start', song: el.dataset.v }),
    forget: el => send({ type: 'forget', song: el.dataset.v }),
  },
  keys: { 'mod+l': ['Listen / stop', toggleListen] },
  palette: () => [
    { label: listening() ? 'Stop listening' : 'Start listening', hint: '⌘L', run: toggleListen },
    ...['manual', 'assist', 'auto'].map(m => ({ label: `Slides: ${m[0].toUpperCase() + m.slice(1)}`, run: () => send({ type: 'mode', value: m }) })),
  ],
  init() {
    app.subscribe('live', () => {
      const h = app.LV.heard;
      if (h && h !== feed[0]?.text) { feed.unshift({ text: h, t: new Date().toLocaleTimeString([], { hour12: false }) }); feed.length = Math.min(feed.length, 14); }
    });
  },
};
