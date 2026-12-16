// UI kit: DOM helpers, the patch() renderer and small HTML builders shared by every module.
// Modules build their markup as template strings with these builders and hand it to patch(),
// which updates the live DOM in place (no flicker, focus and iframes are kept).

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const cls = (...xs) => xs.filter(Boolean).join(' ');
export const base = p => String(p).split('/').pop();

export function mmss(t) {
  const neg = t < 0; t = Math.abs(Math.round(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (neg ? '−' : '') + (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(s).padStart(2, '0');
}
export function parseDuration(v) {
  const p = String(v).trim().split(':').map(Number);
  return p.some(isNaN) ? null : p.reduce((a, x) => a * 60 + x, 0);
}

// Preferences kept on this computer (not in the engine).
export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('pl.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pl.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

// Section colours, shared by slides, the song bar and the lighting map.
const GROUPS = [['pre-chorus', '#ff9f0a'], ['chorus', '#ff375f'], ['bridge', '#bf5af2'], ['verse', '#0a84ff'],
  ['intro', '#64d2ff'], ['outro', '#64d2ff'], ['ending', '#64d2ff'], ['tag', '#ffd60a']];
export const groupColor = name => (GROUPS.find(([k]) => String(name).toLowerCase().includes(k)) || [0, '#8e8e93'])[1];

// ---- patch: morph `el`'s children into `html` --------------------------------------------------
// Rules: an element whose tag (or data-key) differs is replaced; otherwise its attributes and
// children are updated in place. A focused field keeps what the operator is typing. An element
// with data-keep="x" is left alone while its value stays the same (iframes, live meters).
const tpl = document.createElement('template');
export function patch(el, html) {
  if (el._html === html) return;
  el._html = html;
  tpl.innerHTML = html;
  morphChildren(el, tpl.content);
}
function same(a, b) {
  return a.nodeType === b.nodeType && a.nodeName === b.nodeName
    && (a.nodeType !== 1 || (a.getAttribute('data-key') === b.getAttribute('data-key')));
}
function morphChildren(a, b) {
  const an = [...a.childNodes], bn = [...b.childNodes];
  bn.forEach((y, i) => {
    const x = an[i];
    if (!x) a.appendChild(y);
    else if (!same(x, y)) a.replaceChild(y, x);
    else if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; }
    else morphEl(x, y);
  });
  for (let i = an.length - 1; i >= bn.length; i--) an[i].remove();
}
function morphEl(x, y) {
  const keep = y.getAttribute('data-keep');
  if (keep !== null && x.getAttribute('data-keep') === keep) return;
  for (const { name } of [...x.attributes]) if (!y.hasAttribute(name)) x.removeAttribute(name);
  for (const { name, value } of y.attributes) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
  const tag = x.tagName, focused = document.activeElement === x;
  if (tag === 'INPUT') {
    if (!focused) {
      if (x.type === 'checkbox' || x.type === 'radio') x.checked = y.hasAttribute('checked');
      else if (x.value !== (y.getAttribute('value') ?? '')) x.value = y.getAttribute('value') ?? '';
    }
    return;
  }
  if (tag === 'TEXTAREA') { if (!focused && x.value !== y.textContent) x.value = y.textContent; return; }
  morphChildren(x, y);
  if (tag === 'SELECT' && !focused) {
    const i = [...y.children].findIndex(o => o.hasAttribute('selected'));
    if (i >= 0 && x.selectedIndex !== i) x.selectedIndex = i;
  }
}

// ---- builders ------------------------------------------------------------------------------------
// Controls send their module's actions: data-act="module.name" on click, data-change on change,
// data-input while dragging. The value travels in data-v (or the control's own value).

// attrs is added to every button (e.g. data-k="size"), so one action can serve several segments.
export const seg = (act, opts, cur, attrs = '', extra = '') => `<div class="seg ${extra}" role="radiogroup">${opts.map(([v, label]) =>
  `<button type="button" data-act="${act}" data-v="${esc(v)}" ${attrs} class="${String(cur) === String(v) ? 'sel' : ''}" role="radio" aria-checked="${String(cur) === String(v)}">${esc(label)}</button>`).join('')}</div>`;

export const toggle = (act, on, label, extra = '') =>
  `<input type="checkbox" class="switch" data-change="${act}" ${on ? 'checked' : ''} aria-label="${esc(label)}" ${extra}>`;

// The action runs while dragging (event type 'input') and once on release ('change').
export const slider = (act, value, { min = 0, max = 100, step = 1, label = '', unit = '%', show, attrs = '' } = {}) =>
  `<div class="slider"><span>${esc(label)}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-input="${act}" data-change="${act}" data-unit="${esc(unit)}" ${attrs} aria-label="${esc(label)}"><output>${show ?? value + unit}</output></div>`;

export const select = (act, opts, cur, extra = '') => `<select class="field" data-change="${act}" ${extra}>${opts.map(([v, label]) =>
  `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;

// A titled panel (Resolve-style header strip) with optional header actions.
export const panel = (title, body, actions = '', extra = '') =>
  `<section class="panel ${extra}"><header class="panel-head"><h3>${esc(title)}</h3>${actions ? `<div class="acts">${actions}</div>` : ''}</header>${body}</section>`;

// A property row: label (with optional hint) on the left, control on the right.
export const prop = (label, control, hint = '') =>
  `<div class="prop"><div class="lab"><span>${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span></div><div class="ctl">${control}</div></div>`;

// A media thumbnail; clicking it plays the item on Program, dragging it adds it to the playlist.
export function thumb(m, on = false) {
  const src = `/media/${encodeURIComponent(m.id)}`;
  return `<div class="thumb ${on ? 'on' : ''}" draggable="true" data-drag-media="${esc(m.id)}" data-act="media.play" data-v="${esc(m.id)}" title="${esc(m.name)}" tabindex="0" role="button" data-key="m-${esc(m.id)}">
    ${m.kind === 'video' ? `<video src="${src}#t=1" muted preload="metadata" playsinline></video>` : `<img src="${src}" alt="" loading="lazy">`}
    <span class="kind">${ic(m.kind === 'video' ? 'video' : 'photo', 'sm')}</span></div>`;
}

export const empty = (icon, title, text, actions = '') =>
  `<div class="empty">${ic(icon)}<h2>${esc(title)}</h2><p>${esc(text)}</p>${actions ? `<div class="row-acts">${actions}</div>` : ''}</div>`;
