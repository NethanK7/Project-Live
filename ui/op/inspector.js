'use strict';
// Part of the operator window (see main.js for the load order).

// ---- inspector ---------------------------------------------------------------------------
function renderInspector() {
  if (!S) return;
  $$('#tabs button').forEach(b => b.classList.toggle('sel', b.dataset.v === tab));
  const a = document.activeElement;
  if (a && $('#insp').contains(a) && a.matches('input:not([type=checkbox]), textarea, select')) return;  // never fight the operator's typing
  const top = $('#insp').scrollTop;
  $('#insp').innerHTML = { show: inspShow, messages: inspMessages, lights: inspLights, pad: inspPad, ai: inspAI }[tab]();
  $('#insp').scrollTop = top;
  $$('#insp input[type=range]').forEach(r => r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%'));
  renderRig(); renderLive(); renderPadStatus(); tick();
}

const sel = (cond) => cond ? 'sel' : '';
const segHtml = (key, opts, cur, attr = 'data-theme') => `<div class="seg sm">${opts.map(([v, label]) =>
  `<button ${attr}="${key}" data-v="${esc(v)}" class="${sel(String(cur) === String(v))}">${esc(label)}</button>`).join('')}</div>`;
const sw = (cmd, key, v, cls, cur, title, inner = '') => `<button class="sw ${cls} ${sel(cur === v)}" ${cmd}="${key}" data-v="${esc(v)}" title="${esc(title)}" aria-label="${esc(title)}">${inner}</button>`;

function inspShow() {
  const t = S.theme;
  const mediaSw = L.media.map(m => sw('data-theme', 'bg', 'media:' + m.id, '', t.bg, m.name,
    m.kind === 'video' ? `<video src="/media/${encodeURIComponent(m.id)}#t=1" muted preload="metadata"></video>` : `<img src="/media/${encodeURIComponent(m.id)}" alt="">`)).join('');
  const colors = ['#ffffff', '#fff3c4', '#cfe8ff', '#ffd1dc', '#111111'];
  const ml = S.media_layer && mediaItem(S.media_layer.id);
  return `
  <div class="box"><div class="box-title">THEME</div><div class="panel">
    <div class="prow col"><span>Background</span><div class="swatches">${PRESETS.map(([v, n]) => sw('data-theme', 'bg', v, 'bg-' + v, t.bg, n)).join('')}${mediaSw}
      <button class="sw" data-do="addmedia" title="Add an image or video background" style="display:flex;align-items:center;justify-content:center;background:var(--fill)">${ic('plus', 'sm')}</button></div></div>
    <div class="prow"><span>Font</span><select class="field" style="width:150px" data-theme-select="font">${[['system', 'SF Pro'], ['serif', 'New York'], ['rounded', 'SF Rounded'], ['condensed', 'Condensed'], ['mono', 'SF Mono']]
      .map(([v, n]) => `<option value="${v}" ${t.font === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="prow"><span>Size</span>${segHtml('size', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], t.size)}</div>
    <div class="prow"><span>Position</span>${segHtml('align', [['top', 'Top'], ['center', 'Centre'], ['lower', 'Lower third']], t.align)}</div>
    <div class="prow"><span>Colour</span><div class="colors">${colors.map(c => `<button data-theme="color" data-v="${c}" class="${sel(t.color === c)}" style="background:${c}" aria-label="Text colour ${c}"></button>`).join('')}</div></div>
    <div class="prow"><span>Shadow</span><input type="checkbox" class="switch" data-theme-check="shadow" ${t.shadow ? 'checked' : ''} aria-label="Text shadow"></div>
    <div class="prow"><span>All caps</span><input type="checkbox" class="switch" data-theme-check="caps" ${t.caps ? 'checked' : ''} aria-label="All caps"></div>
    <div class="prow"><span>Transition</span>${segHtml('transition', [['fade', 'Fade'], ['cut', 'Cut']], t.transition)}</div>
  </div></div>
  <div class="box"><div class="box-title">MEDIA LAYER</div><div class="panel">
    <div class="prow"><span>${ml ? esc(ml.name) : '<span class="sub">Nothing playing</span>'}</span>${ml ? `<button class="btn sm" data-clear="media">Stop</button>` : `<button class="btn sm" data-do="mediaview">Browse</button>`}</div>
  </div></div>
  ${stageBox()}`;
}
function stageBox() {
  return `<div class="box"><div class="box-title">STAGE DISPLAY<button class="btn" data-do="openstage">Open</button></div><div class="panel">
    ${[['next', 'Next slide'], ['clock', 'Clock'], ['section', 'Section name'], ['ai', 'AI status']].map(([k, n]) =>
      `<div class="prow"><span>${n}</span><input type="checkbox" class="switch" data-stage="${k}" ${S.stage[k] ? 'checked' : ''} aria-label="${n}"></div>`).join('')}
    <div class="prow"><span>Timer</span><select class="field" style="width:150px" data-stage-timer>
      <option value="">None</option>${S.timers.map(x => `<option value="${esc(x.id)}" ${S.stage.timer === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
  </div></div>`;
}

function inspMessages() {
  const quick = ['Welcome! We’re glad you’re here', 'Please silence your phones', 'The service will begin shortly'];
  return `
  <div class="box"><div class="box-title">AUDIENCE MESSAGE</div><div class="panel">
    <div class="prow col"><input class="field" id="msgText" value="${esc(S.message.text)}" maxlength="240" placeholder="Type a message for the screen" autocomplete="off">
      <div class="ctl"><button class="btn sm ${S.message.on ? 'on' : ''}" data-do="msg">${S.message.on ? 'Hide' : 'Show'}</button><span class="sub">Shown over everything</span></div>
      <div class="chips" style="background:none;box-shadow:none;padding:0">${quick.map(q => `<button class="chip ghost" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>
  </div></div>
  <div class="box"><div class="box-title">STAGE MESSAGE</div><div class="panel">
    <div class="prow col"><input class="field" id="stageText" value="${esc(S.stage_message.text)}" maxlength="240" placeholder="Only the band sees this" autocomplete="off">
      <div class="ctl"><button class="btn sm ${S.stage_message.on ? 'on' : ''}" data-do="stagemsg">${S.stage_message.on ? 'Hide' : 'Show on stage'}</button></div></div>
  </div></div>
  <div class="box"><div class="box-title">TIMERS<button class="btn" data-do="addtimer">${ic('plus', 'sm')}Timer</button></div><div class="panel">
    ${S.timers.map(t => `<div class="timer" data-timer="${esc(t.id)}">
      <div><div class="name">${esc(t.name)}</div><div class="sub" style="color:var(--label-3);font-size:11.5px">${mmss(t.duration)} countdown</div></div>
      <div class="clock" data-clock="${esc(t.id)}">${mmss(t.left)}</div>
      <div class="acts">
        <button class="btn sm icon" data-tcmd="${t.running ? 'pause' : 'start'}" title="${t.running ? 'Pause' : 'Start'}">${ic(t.running ? 'pause' : 'play', 'sm')}</button>
        <button class="btn sm icon" data-tcmd="reset" title="Reset">${ic('reset', 'sm')}</button>
        <button class="btn sm icon plain" data-tedit title="Rename or change the time">${ic('edit', 'sm')}</button>
        <span style="flex:1"></span>
        <label class="chk"><input type="checkbox" data-tshow="audience" ${S.props.timer === t.id ? 'checked' : ''}>Screen</label>
        <label class="chk"><input type="checkbox" data-tshow="stage" ${S.stage.timer === t.id ? 'checked' : ''}>Stage</label>
        <button class="btn sm icon plain" data-tdel title="Delete">${ic('trash', 'sm')}</button></div></div>`).join('')
      || '<div class="prow"><span class="sub">No timers</span></div>'}
  </div></div>`;
}

function lightsParts() {
  const g = S.lighting;
  const o = g.output;
  const lookBg = l => l.colors.length > 1 ? `linear-gradient(135deg, ${l.colors.join(', ')})` : l.colors[0];
  const looks = g.looks.map(l => l.name);
  const live = song(S.live.song);
  const over = (live && g.song_map[live.id]) || {};
  const kinds = [['verse', 'Verse'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['other', 'Other']];
  const fxName = { chase: 'Chase', wave: 'Wave', pulse: 'Pulse', rainbow: 'Rainbow', sparkle: 'Sparkle', strobe: 'Strobe', circle: 'Circle' };
  const stage = `
  <div class="box"><div class="box-title">STAGE<span class="pill ${o.protocol === 'off' ? '' : g.error ? 'warn' : 'ok'}">${o.protocol === 'off' ? 'Preview only' : g.error ? 'Error' : (o.protocol === 'artnet' ? 'Art-Net' : 'sACN') + ' live'}</span></div>
    <div class="rig" id="rig">${Array.from({ length: g.fixtures || g.rig.count }, (_, i) => `<i class="fix" data-f="${i}"></i>`).join('')}</div>
    <div class="live-ctl"><button class="btn sm ${g.blackout ? 'on-red' : ''}" data-light-do="blackout" title="All lights off now">${g.blackout ? 'Blackout on' : 'Blackout'}</button>
      <button class="btn sm" data-light-do="flash" title="Hit the lights (max 3 a second)">Flash</button>
      <button class="btn sm" data-light-do="patch">Patch…</button></div></div>`;
  const looksHtml = `<div class="looks">${g.looks.map(l =>
    `<button class="look ${sel(g.look === l.name)}" data-look="${esc(l.name)}" style="background:${l.level === 0 ? '#000' : lookBg(l)}">${l.fx ? `<span class="fxb">${fxName[l.fx] || ''}</span>` : ''}<span class="ed" data-look-edit="${esc(l.name)}" title="Edit look">Edit</span>${esc(l.name)}</button>`).join('')}
    <button class="look add" data-light-do="new-look">+ New look</button></div>`;
  const settings = `
  <div class="box"><div class="box-title">LEVELS</div><div class="panel">
    <div class="prow"><div class="slider-row" style="width:100%"><span>Master</span><input type="range" min="0" max="100" value="${Math.round(g.master * 100)}" data-light="master" aria-label="Master brightness"><b>${Math.round(g.master * 100)}%</b></div></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Music</span><input type="range" min="0" max="100" value="${Math.round(g.reactive * 100)}" data-light="reactive" aria-label="How much the lights move with the music"><b>${Math.round(g.reactive * 100)}%</b></div></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Fade</span><input type="range" min="0" max="100" value="${Math.round(g.fade * 10)}" data-light-fade aria-label="Seconds to fade between looks"><b>${g.fade.toFixed(1)} s</b></div></div>
    <div class="prow"><span>Effects follow the tempo${g.bpm ? ` <span class="sub">(${Math.round(g.bpm)} BPM)</span>` : ''}</span><input type="checkbox" class="switch" data-light-check="beat_sync" ${g.beat_sync ? 'checked' : ''} aria-label="Beat sync"></div>
  </div></div>
  <div class="box"><div class="box-title">FOLLOW THE SONG</div><div class="panel">
    <div class="prow"><span>Change look per section</span><input type="checkbox" class="switch" data-light-check="follow" ${g.follow ? 'checked' : ''} aria-label="Follow sections"></div>
    ${kinds.map(([k, n]) => `<div class="prow"><span style="display:flex;align-items:center;gap:8px"><i style="width:9px;height:9px;border-radius:3px;background:${groupColor(n)}"></i>${n}</span>
      <select class="field" style="width:140px" data-light-map="${k}">${looks.map(l => `<option ${g.map[k] === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
  </div></div>
  ${live ? `<div class="box"><div class="box-title">THIS SONG · ${esc(live.title.toUpperCase())}</div><div class="panel">
    ${kinds.map(([k, n]) => `<div class="prow"><span>${n}</span>
      <select class="field" style="width:140px" data-light-song="${k}"><option value="">Show default (${esc(g.map[k])})</option>${looks.map(l => `<option ${over[k] === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
  </div></div>` : ''}
  <div class="box"><div class="box-title">DMX OUTPUT</div><div class="panel">
    <div class="prow"><span>Protocol</span>${segHtml('protocol', [['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN']], o.protocol, 'data-light-out')}</div>
    <div class="prow"><span>Address</span><input class="field" style="width:150px" id="lHost" value="${esc(o.host)}" spellcheck="false"></div>
    <div class="prow"><span>Universe</span><input class="field" style="width:80px" id="lUni" type="number" min="0" max="32767" value="${o.universe}"></div>
    ${g.error ? `<div class="prow"><span class="sub" style="color:var(--orange);white-space:normal">${esc(g.error)}</span></div>` : ''}
    <div class="prow"><span>Fixtures</span><span class="sub">${g.groups.map(x => `${x.count}× ${esc(x.name)}`).join(' · ')}</span></div>
    <div class="prow"><span class="sub" style="white-space:normal">Test without lights: run QLC+ with an Art-Net input on this computer (address 127.0.0.1).</span></div>
  </div></div>`;
  return { stage, looks: `<div class="box"><div class="box-title">LOOKS</div>${looksHtml}</div>`, looksHtml, settings };
}
function inspLights() {
  if (!S.lighting) return '';
  const p = lightsParts();
  return p.stage + p.looks + p.settings;
}
