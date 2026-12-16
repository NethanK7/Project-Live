'use strict';
// Part of the operator window (see main.js for the load order).

// ---- lighting editors -----------------------------------------------------------------------------
let lookEditing = null, lookCols = [], patchGroups = [];
const FX_LABEL = { static: 'Static', chase: 'Chase', wave: 'Wave', pulse: 'Pulse on the beat', rainbow: 'Rainbow', sparkle: 'Sparkle', strobe: 'Strobe (max 3/s)', circle: 'Circle (movers)' };
const TYPE_LABEL = { rgb: 'RGB (3)', drgb: 'Dimmer + RGB (4)', rgbw: 'RGBW (4)', rgba: 'RGBA (4)', dimmer: 'Dimmer (1)', mover: 'Moving head (6)' };
function renderLookCols() {
  $('#lkCols').innerHTML = lookCols.map((c, i) => `<input type="color" value="${c}" data-lkc="${i}" title="Right-click to remove">`).join('')
    + (lookCols.length < 8 ? '<button class="btn sm" type="button" id="lkAdd">+</button>' : '');
}
function openLookEditor(name) {
  const g = S.lighting, l = g.looks.find(x => x.name === name);
  lookEditing = l ? l.name : null;
  $('#lookDlgTitle').textContent = l ? 'Edit Look' : 'New Look';
  $('#lkName').value = l?.name || '';
  lookCols = [...(l?.colors || ['#1e56ff', '#19c3ff'])];
  renderLookCols();
  $('#lkLevel').value = Math.round((l?.level ?? 1) * 100);
  $('#lkFx').innerHTML = g.fx_list.map(f => `<option value="${f}" ${(l?.fx || 'static') === f ? 'selected' : ''}>${FX_LABEL[f] || f}</option>`).join('');
  $('#lkSpeed').value = String(l?.speed ?? 1);
  $('#lkPan').value = Math.round((l?.pos?.[0] ?? 0.5) * 100); $('#lkTilt').value = Math.round((l?.pos?.[1] ?? 0.5) * 100);
  $('#lkDelete').hidden = !l;
  $('#lookDlg').returnValue = '';
  $('#lookDlg').showModal();
}
$('#lkCols').addEventListener('input', e => { if (e.target.dataset.lkc) lookCols[Number(e.target.dataset.lkc)] = e.target.value; });
$('#lkCols').addEventListener('contextmenu', e => { if (e.target.dataset.lkc && lookCols.length > 1) { e.preventDefault(); lookCols.splice(Number(e.target.dataset.lkc), 1); renderLookCols(); } });
$('#lkCols').addEventListener('click', e => { if (e.target.id === 'lkAdd') { lookCols.push(lookCols.at(-1) || '#ffffff'); renderLookCols(); } });
$('#lkDelete').onclick = async () => {
  if (await ask({ title: `Delete “${lookEditing}”?`, message: 'Sections that used it switch to the first look.', ok: 'Delete', danger: true, input: false })) {
    send({ type: 'light_set', key: 'look_delete', value: lookEditing });
    $('#lookDlg').close();
  }
};
$('#lookDlg').addEventListener('close', () => {
  if ($('#lookDlg').returnValue !== 'save' || !$('#lkName').value.trim()) return;
  send({ type: 'light_set', key: 'look_save', value: { was: lookEditing, name: $('#lkName').value.trim(), colors: lookCols,
    level: $('#lkLevel').value / 100, fx: $('#lkFx').value, speed: Number($('#lkSpeed').value), pos: [$('#lkPan').value / 100, $('#lkTilt').value / 100] } });
});
function renderPatch() {
  $('#patchRows').innerHTML = patchGroups.map((x, i) => `<tr data-pg="${i}">
    <td><input class="field" data-pf="name" value="${esc(x.name)}" maxlength="24"></td>
    <td><select class="field" data-pf="type">${Object.entries(TYPE_LABEL).map(([v, n]) => `<option value="${v}" ${x.type === v ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
    <td><input class="field" data-pf="count" type="number" min="1" max="128" value="${x.count}"></td>
    <td><input class="field" data-pf="universe" type="number" min="0" max="15" value="${x.universe}"></td>
    <td><input class="field" data-pf="start" type="number" min="1" max="512" value="${x.start}"></td>
    <td>${patchGroups.length > 1 ? `<button class="btn sm icon plain" type="button" data-pdel="${i}" title="Remove">${ic('trash', 'sm')}</button>` : ''}</td></tr>`).join('');
}
function openPatch() { patchGroups = S.lighting.groups.map(x => ({ ...x })); renderPatch(); $('#patchDlg').returnValue = ''; $('#patchDlg').showModal(); }
$('#patchRows').addEventListener('change', e => {
  const f = e.target.dataset.pf, i = Number(e.target.closest('[data-pg]').dataset.pg);
  patchGroups[i][f] = ['count', 'universe', 'start'].includes(f) ? Number(e.target.value) : e.target.value;
});
$('#patchRows').addEventListener('click', e => { const d = e.target.closest('[data-pdel]'); if (d) { patchGroups.splice(Number(d.dataset.pdel), 1); renderPatch(); } });
$('#patchAdd').onclick = () => {
  const last = patchGroups.at(-1), ch = { rgb: 3, drgb: 4, rgbw: 4, rgba: 4, dimmer: 1, mover: 6 };
  patchGroups.push({ name: `Group ${patchGroups.length + 1}`, type: 'rgb', count: 4, universe: last?.universe || 0, start: last ? last.start + last.count * ch[last.type] : 1 });
  renderPatch();
};
$('#patchDlg').addEventListener('close', () => { if ($('#patchDlg').returnValue === 'save') send({ type: 'light_set', key: 'groups', value: patchGroups }); });
function lightDo(what) {
  if (what === 'blackout') send({ type: 'light_set', key: 'blackout', value: !S.lighting.blackout });
  else if (what === 'flash') send({ type: 'light_set', key: 'flash', value: true });
  else if (what === 'patch') openPatch();
  else if (what === 'new-look') openLookEditor(null);
}

function inspPad() {
  const target = songPadTarget();
  const sub = pad.on
    ? (pad.follow && target ? `Following “${target.songTitle}”${target.shift ? ` (${target.shift > 0 ? '+' : ''}${target.shift} st)` : ''}` : 'Playing ambient drone')
    : (target ? `Song key: ${target.finalKey}` : 'Off · Pick a key or press Play');
  return `
  <div class="box"><div class="pad-hero">
    <div class="pad-head">
      <div><div class="pad-key-big ${pad.on ? 'on' : ''}">${esc(pad.key)}</div><div class="pad-sub">${esc(sub)}</div></div>
      <div style="display:flex;gap:6px">
        <button class="btn ${pad.auto ? 'on' : ''}" data-pad-auto style="${pad.auto ? 'background:var(--green);color:#04220f' : ''}" title="Figure out the key from the music and turn on the pad automatically">✦ Auto Pad</button>
        <button class="btn ${pad.on ? 'on' : 'primary'}" data-pad-toggle style="${pad.on ? 'background:var(--purple)' : ''}">${ic(pad.on ? 'pause' : 'play', 'sm')}${pad.on ? 'Stop' : 'Play'}</button>
      </div>
    </div>
  </div></div>
  <div class="box"><div class="box-title">KEYS<span class="sub" style="font-weight:400;text-transform:none;letter-spacing:0">${target ? `Song: ${esc(target.finalKey)}` : 'Tap to switch'}</span></div>
    <div class="pad-keys">${PAD_KEYS.map(k => `<button class="pad-key ${sel(pad.key === k)} ${target?.finalKey === k ? 'song-key' : ''}" data-pad-key="${esc(k)}">${esc(k)}</button>`).join('')}</div>
  </div>
  <div class="box"><div class="box-title">PAD SOUND</div><div class="panel">
    <div class="prow"><span>Follow song & AI key<div class="sub">Crossfades when the song or key changes</div></span><input type="checkbox" class="switch" data-pad-follow ${pad.follow ? 'checked' : ''} aria-label="Follow song key"></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Volume</span><input type="range" min="0" max="100" value="${Math.round(pad.vol * 100)}" data-pad-vol aria-label="Pad volume"><b>${Math.round(pad.vol * 100)}%</b></div></div>
    <div class="prow"><div class="slider-row" style="width:100%"><span>Warmth</span><input type="range" min="0" max="100" value="${Math.round(pad.warmth * 100)}" data-pad-warmth aria-label="Pad warmth"><b>${Math.round(pad.warmth * 100)}%</b></div></div>
  </div></div>`;
}

function inspAI() {
  const s = song(view.id);
  const rec = S.audio.mode === 'record';
  return `
  <div class="box"><div class="ai-hero">
    <div class="state" id="aiState"><span class="dot"></span><span id="aiStateText">Idle</span></div>
    <div class="song" id="aiSong"></div>
    <div class="why" id="aiWhy">Press Listen and play music.</div>
    <div class="kv">
      <div><i>KEY</i><b id="aiKey">–</b></div>
      <div><i>SPEECH MODEL</i><b id="aiModel">–</b></div>
      <div><i>POSITION</i><b id="aiPos">–</b><span class="meterbar"><u id="aiPosBar"></u></span></div>
      <div><i>MATCH</i><b id="aiMatch">–</b><span class="meterbar"><u id="aiMatchBar"></u></span></div>
    </div>
    <div class="heard"><b>HEARD</b><span id="aiHeard">…</span></div>
    <button class="btn listen-btn ${S.audio.mode === 'listen' ? 'on' : ''}" data-do="listen" style="width:100%;margin-top:12px" ${rec ? 'disabled' : ''}>
      <span class="wave"><i></i><i></i><i></i><i></i></span>${S.audio.mode === 'listen' ? 'Stop Listening' : 'Start Listening'}</button>
  </div></div>
  <div class="box"><div class="box-title">DETECTORS</div><div class="panel">
    <div class="prow"><span>Music match<div class="sub">Songs you taught it (recorded once)</div></span><input type="checkbox" class="switch" data-ai="music" ${S.ai.music ? 'checked' : ''} aria-label="Music match"></div>
    <div class="prow"><span>Lyrics<div class="sub">Hears the words. No recording needed</div></span><input type="checkbox" class="switch" data-ai="lyrics" ${S.ai.lyrics ? 'checked' : ''} aria-label="Lyrics"></div>
    <div class="prow"><span>Speech model</span><select class="field" style="width:150px" data-ai-model>${[['tiny.en', 'Fast (tiny)'], ['base.en', 'Balanced (base)'], ['small.en', 'Accurate (small)'], ...(S.ai.custom || []).map(m => [m, `Trained: ${m}`])]
      .map(([v, n]) => `<option value="${v}" ${S.ai.model === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div></div>
  <div class="box"><div class="box-title">TEACH</div><div class="panel"><div class="prow col">
    <span style="white-space:normal;color:var(--label-2)">${!s ? 'Select a song first.' : rec ? `Recording <b style="color:var(--label)">${esc(song(S.audio.song)?.title)}</b>. Click each slide as it is sung, then stop.`
      : s.learned ? `<b style="color:var(--label)">${esc(s.title)}</b> is learned (${mmss(s.duration)}, ${s.cues.length} cues).` : `Play <b style="color:var(--label)">${esc(s.title)}</b> once and click each slide as it is sung. Then it is recognised from its music too.`}</span>
    <div class="ctl"><button class="btn sm" data-do="teach" ${!s || S.audio.mode === 'listen' ? 'disabled' : ''} style="${rec ? 'background:var(--red);color:#fff' : ''}">${ic('record', 'sm')}${rec ? 'Stop & Save' : 'Record'}</button>
      <span class="sub" id="recInfo"></span>${s?.learned && !rec ? `<button class="btn sm plain danger" data-do="forget">Forget</button>` : ''}</div></div></div></div>
  <div class="box"><div class="box-title">ACTIVITY</div><div class="panel"><ul class="log">${S.log.map(e => `<li class="${e.kind}"><time>${e.t}</time><span>${esc(e.text)}</span></li>`).join('') || '<li>Nothing yet</li>'}</ul></div></div>`;
}

function renderRig() {
  const rig = $('#rig') || document.createElement('div');
  $$('.fix', rig).forEach((f, i) => {
    const c = RGB[i] || S?.lighting?.rgb?.[i] || [0, 0, 0];
    const col = `rgb(${c[0]},${c[1]},${c[2]})`;
    const lum = (c[0] + c[1] + c[2]) / 765;
    f.style.background = `radial-gradient(circle at 50% 45%, #fff ${lum * 12}%, ${col} ${20 + lum * 20}%, rgba(0,0,0,.6) 100%)`;
    f.style.boxShadow = `inset 0 0 0 1.5px #2b2b2e, 0 0 ${6 + lum * 22}px ${lum * 6}px ${col}`;
  });
  $$('#stage .fx').forEach((f, i) => {
    const c = RGB[i] || S?.lighting?.rgb?.[i] || [0, 0, 0];
    const m = Math.max(...c) || 1;
    f.style.setProperty('--c', `rgb(${c.map(v => Math.round(v / m * 255)).join(',')})`);   // hue at full, brightness as opacity
    f.style.setProperty('--o', (Math.max(...c) / 255).toFixed(3));
  });
}
