// Lyrics › the inspector on the right: Theme, Messages (with timers), and tabs other modules add.
import { app } from '/framework/core.js';
import { esc, ic, mmss, panel, prop, seg, select, toggle } from '/framework/kit.js';
import { ui } from './ui.js';

const PRESETS = [['aurora', 'Aurora'], ['sunset', 'Sunset'], ['deep', 'Deep'], ['forest', 'Forest'], ['none', 'Black']];
const COLORS = ['#ffffff', '#fff3c4', '#cfe8ff', '#ffd1dc', '#111111'];
const FONTS = [['system', 'SF Pro'], ['serif', 'New York'], ['rounded', 'SF Rounded'], ['condensed', 'Condensed'], ['mono', 'SF Mono']];
const QUICK = ['Welcome! We’re glad you’re here', 'Please silence your phones', 'The service will begin shortly'];

function theme() {
  const t = app.S.theme;
  const sw = (v, label, inner = '', extra = '') => `<button type="button" class="swatch ${extra} ${t.bg === v ? 'sel' : ''}" data-act="lyrics.theme" data-k="bg" data-v="${esc(v)}" title="${esc(label)}" aria-label="${esc(label)}">${inner}</button>`;
  const media = app.on('media') ? app.L.media.map(m => sw('media:' + m.id, m.name, m.kind === 'video'
    ? `<video src="/media/${encodeURIComponent(m.id)}#t=1" muted preload="metadata"></video>` : `<img src="/media/${encodeURIComponent(m.id)}" alt="">`)).join('') : '';
  return panel('Background', `<div class="swatches">${PRESETS.map(([v, n]) => sw(v, n, '', 'bg-' + v)).join('')}${media}
      ${app.on('media') ? `<button type="button" class="swatch add" data-act="media.add" title="Add an image or video" aria-label="Add media">${ic('plus', 'sm')}</button>` : ''}</div>`)
    + panel('Text', prop('Font', select('lyrics.themeSelect', FONTS, t.font, 'data-k="font"'))
      + prop('Size', seg('lyrics.theme', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], t.size, 'data-k="size"'))
      + prop('Position', seg('lyrics.theme', [['top', 'Top'], ['center', 'Centre'], ['lower', 'Lower ⅓']], t.align, 'data-k="align"'))
      + prop('Colour', `<div class="colors">${COLORS.map(c => `<button type="button" data-act="lyrics.theme" data-k="color" data-v="${c}" class="${t.color === c ? 'sel' : ''}" style="background:${c}" aria-label="Text colour ${c}"></button>`).join('')}</div>`)
      + prop('Shadow', toggle('lyrics.themeCheck', t.shadow, 'Text shadow', 'data-k="shadow"'))
      + prop('All caps', toggle('lyrics.themeCheck', t.caps, 'All caps', 'data-k="caps"'))
      + prop('Transition', seg('lyrics.theme', [['fade', 'Fade'], ['cut', 'Cut']], t.transition, 'data-k="transition"')));
}

function messages() {
  const S = app.S;
  const msgBox = (title, key, stage, placeholder, showLabel) => {
    const m = stage ? S.stage_message : S.message;
    return panel(title, `<div class="stack">
      <input class="field" data-change="lyrics.msgText" data-enter="lyrics.msgShow" ${stage ? 'data-stage="1"' : ''} value="${esc(m.text)}" maxlength="240" placeholder="${esc(placeholder)}" autocomplete="off">
      <div class="row-acts"><button type="button" class="btn sm ${m.on ? 'on' : ''}" data-act="lyrics.msgToggle" ${stage ? 'data-stage="1"' : ''}>${m.on ? 'Hide' : showLabel}</button></div>
      ${stage ? '' : `<div class="chips">${QUICK.map(q => `<button type="button" class="chip" data-act="lyrics.msgQuick" data-v="${esc(q)}">${esc(q)}</button>`).join('')}</div>`}
    </div>`);
  };
  const timers = S.timers.map(t => `<div class="timer" data-timer="${esc(t.id)}">
      <div><div class="name">${esc(t.name)}</div><small>${mmss(t.duration)} countdown</small></div>
      <div class="clock" data-clock="${esc(t.id)}">${mmss(t.left)}</div>
      <div class="acts">
        <button type="button" class="btn sm icon" data-act="lyrics.timer" data-v="${t.running ? 'pause' : 'start'}" title="${t.running ? 'Pause' : 'Start'}">${ic(t.running ? 'pause' : 'play', 'sm')}</button>
        <button type="button" class="btn sm icon" data-act="lyrics.timer" data-v="reset" title="Reset">${ic('reset', 'sm')}</button>
        <button type="button" class="btn sm icon ghost" data-act="lyrics.timerEdit" title="Rename or change the time">${ic('edit', 'sm')}</button>
        <span class="grow"></span>
        <label class="chk"><input type="checkbox" data-change="lyrics.timerShow" data-v="audience" ${S.props.timer === t.id ? 'checked' : ''}>Screen</label>
        <label class="chk"><input type="checkbox" data-change="lyrics.timerShow" data-v="stage" ${S.stage.timer === t.id ? 'checked' : ''}>Stage</label>
        <button type="button" class="btn sm icon ghost" data-act="lyrics.timerDelete" title="Delete">${ic('trash', 'sm')}</button></div></div>`).join('')
    || '<p class="hint">No timers</p>';
  return msgBox('Audience message', 'msg', false, 'Type a message for the screen', 'Show')
    + msgBox('Stage message', 'stage', true, 'Only the band sees this', 'Show on stage')
    + panel('Timers', timers, `<button type="button" class="btn xs" data-act="lyrics.timerAdd">${ic('plus', 'sm')}Timer</button>`);
}

export function inspector() {
  const tabs = [{ id: 'theme', title: 'Theme', render: theme }, { id: 'messages', title: 'Messages', render: messages }, ...app.slot('lyrics.tabs')];
  const cur = tabs.find(t => t.id === ui.tab) || tabs[0];
  return `<div class="tabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" data-act="lyrics.tab" data-v="${t.id}" class="${t === cur ? 'sel' : ''}" aria-selected="${t === cur}">${esc(t.title)}</button>`).join('')}</div>
    <div class="scroll" data-key="tab-${cur.id}">${cur.render()}</div>`;
}
