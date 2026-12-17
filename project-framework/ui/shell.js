// Project Framework, window side: the frame around the pages: top bar, page bar, status, Settings, ⌘K palette and shortcuts.
// It only shows what modules contribute (slots, pages, settings panes, palette entries, keys).

import { app, dialog, keyName } from './core.js';
import { $, $$, esc, ic, mmss, patch, prefs, toggle } from './kit.js';

export const FRAMEWORK_VERSION = '0.1.0';
let conn = false;

function renderTop() {
  const S = app.S, L = app.L, p = app.playlist();
  patch($('#topbar'), `
    <div class="fw-mark" title="Project Framework ${esc(FRAMEWORK_VERSION)}: the framework this app is built on"><i></i><b>Project Framework</b></div>
    <span class="crumb-sep">/</span>
    <div class="brand">${app.brand.logo ? `<img src="${esc(app.brand.logo)}" alt="">` : ''}<b>${esc(app.brand.name)}</b></div>
    <span class="crumb-sep">/</span>
    <label class="crumb" title="Playlist">${ic('list', 'sm')}<select data-change="shell.playlist" aria-label="Playlist">${L.playlists.lists.map(x =>
      `<option value="${esc(x.id)}" ${x.id === p?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="top-center">${app.slot('topbar.center').join('')}</div>
    <div class="top-right">
      <button class="btn cmdk" data-act="shell.palette" title="Command palette (⌘K)">${ic('search', 'sm')}<span>Search or run…</span><kbd>⌘K</kbd></button>
      ${app.slot('topbar.right').join('')}
      <button class="btn ghost icon" data-act="shell.settings" title="Settings (⌘,)" aria-label="Settings">${ic('gear')}</button>
      <span class="conn ${conn ? 'ok' : ''}" title="${conn ? 'Connected to the engine' : 'Reconnecting to the engine…'}"></span>
    </div>`);
}

function renderBar() {
  patch($('#pbPages'), app.pages().map((m, i) => `<button type="button" data-act="shell.page" data-v="${m.id}" class="${m.id === app.page ? 'sel' : ''}"
      title="${esc(m.title)} (⇧${i + 1})" aria-current="${m.id === app.page ? 'page' : 'false'}">${ic(m.icon, 'lg')}<span>${esc(m.title)}</span></button>`).join(''));
  patch($('#pbStatus'), app.slot('status').join(''));
}

// ---- settings ------------------------------------------------------------------------------------
const setDlg = dialog(`<div class="sheet settings"><nav data-r="nav"></nav><div class="pane" data-r="pane"></div>
  <footer><button class="btn primary" data-act="shell.closeSettings">Done</button></footer></div>`);
let pane = 'modules';
function panes() {
  return [
    { id: 'modules', title: 'Modules', icon: 'grid', render: modulesPane },
    ...app.active().filter(m => m.settings).map(m => ({ id: m.id, ...m.settings })),
    { id: 'keys', title: 'Shortcuts', icon: 'keyboard', render: keysPane },
    { id: 'about', title: 'About', icon: 'info', render: aboutPane },
  ];
}
function renderSettings() {
  if (!setDlg.open) return;
  const ps = panes();
  if (!ps.find(p => p.id === pane)) pane = 'modules';
  patch(setDlg.querySelector('[data-r="nav"]'), ps.map(p => `<button type="button" class="nav-row ${p.id === pane ? 'sel' : ''}" data-act="shell.pane" data-v="${p.id}">${ic(p.icon)}<span>${esc(p.title)}</span></button>`).join(''));
  patch(setDlg.querySelector('[data-r="pane"]'), ps.find(p => p.id === pane).render());
}
function modulesPane() {
  const list = app.S.modules || [];
  return `<h2>Modules</h2><p class="muted">Turn off what you do not use. Its page, buttons and shortcuts disappear, and the engine stops it.</p>
    <div class="group">${list.map(e => {
      const m = app.mod[e.id];
      return `<div class="prop tall"><div class="lab">${m?.icon ? ic(m.icon) : ''}<span>${esc(e.title)}<small>${esc(m?.about || '')}</small></span></div>
        <div class="ctl">${e.optional ? toggle('shell.module', e.on, e.title, `data-v="${esc(e.id)}"`) : '<span class="pill">Core</span>'}</div></div>`;
    }).join('')}</div>`;
}
function keysPane() {
  const nice = k => k.replace('mod+', '⌘ ').replace('shift+', '⇧ ').replace('Arrow', '').replace(/^ $/, 'Space').replace('Right', '→').replace('Left', '←').replace('Escape', 'Esc').replace('Enter', 'Return');
  // numbered keys (slides 1–9, pages ⇧1–9) are shown as one row each
  const rows = keys => {
    const out = [], seen = new Set();
    for (const [k, [label]] of Object.entries(keys)) {
      const n = k.match(/^(shift\+)?\d$/);
      if (!n) { out.push([nice(k), label]); continue; }
      if (seen.has(n[1])) continue;
      seen.add(n[1]);
      out.push([`${n[1] ? '⇧ ' : ''}1 – 9`, label.replace(/\d/, '1–9')]);
    }
    return out.map(([k, l]) => `<kbd>${esc(k)}</kbd><span>${esc(l)}</span>`).join('');
  };
  return `<h2>Keyboard shortcuts</h2>${app.active().filter(m => m.keys).map(m => `<h4>${esc(m.title || 'General')}</h4><div class="keys">${rows(m.keys)}</div>`).join('')}`;
}
function aboutPane() {
  const b = app.brand;
  return `<div class="about">${b.wordmark ? `<img src="${esc(b.wordmark)}" alt="${esc(b.name)}">` : `<h2>${esc(b.name)}</h2>`}<p>Version ${esc(app.S.version || '')}</p>
    ${b.about ? `<p class="muted">${esc(b.about)}</p>` : ''}${b.footer ? `<p class="muted small">${b.footer()}</p>` : ''}
    <p class="fw-about"><span class="fw-mark"><i></i><b>Project Framework</b></span> <span class="muted small">${esc(FRAMEWORK_VERSION)} · ${app.modules.length - 1} modules running</span></p></div>`;
}
export function openSettings(id) { pane = id || pane; setDlg.showModal(); renderSettings(); }

// ---- command palette ---------------------------------------------------------------------------
const palDlg = dialog(`<div class="palette"><div class="pal-search">${ic('search')}<input data-r="q" placeholder="Type a command or search…" autocomplete="off" spellcheck="false" role="combobox"><kbd>esc</kbd></div><ul data-r="list" role="listbox"></ul></div>`);
palDlg.classList.add('pal-dlg');
const palQ = palDlg.querySelector('[data-r="q"]'), palUl = palDlg.querySelector('[data-r="list"]');
let palSel = 0, palList = [];
function paletteItems() {
  const pages = app.pages().map(m => ({ group: 'Pages', label: `Go to ${m.title}`, run: () => app.setPage(m.id) }));
  const mods = app.active().filter(m => m.palette).flatMap(m => m.palette().map(it => ({ group: it.group || m.title, ...it })));
  return [...pages, ...mods, { group: 'App', label: 'Settings', hint: '⌘,', run: () => openSettings() }];
}
function renderPalette() {
  const q = palQ.value.trim().toLowerCase();
  palList = paletteItems().filter(it => !q || (it.label + ' ' + (it.sub || '')).toLowerCase().includes(q)).slice(0, 60);
  palSel = Math.min(palSel, Math.max(0, palList.length - 1));
  let g = '';
  palUl.innerHTML = palList.length ? palList.map((it, i) => (it.group !== g ? `<li class="pal-group">${esc(g = it.group)}</li>` : '')
    + `<li class="pal-item ${i === palSel ? 'sel' : ''}" data-i="${i}" role="option"><span class="t">${esc(it.label)}</span>`
    + (it.sub ? `<span class="sub">${esc(it.sub)}</span>` : '') + (it.hint ? `<kbd>${esc(it.hint)}</kbd>` : '') + '</li>').join('')
    : '<li class="pal-empty">No results</li>';
  palUl.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() { palQ.value = ''; palSel = 0; renderPalette(); palDlg.showModal(); palQ.focus(); }
function runPalette(i) { const it = palList[i]; palDlg.close(); it?.run(); }
palQ.oninput = () => { palSel = 0; renderPalette(); };
palQ.onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % Math.max(1, palList.length); renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(palSel); }
};
palUl.onclick = e => { const li = e.target.closest('.pal-item'); if (li) runPalette(Number(li.dataset.i)); };

// ---- clocks: the status clock and every [data-clock] timer on screen ---------------------------
function tick() {
  const S = app.S; if (!S) return;
  const now = Date.now() / 1000 - S._skew;
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  for (const el of $$('[data-clock]')) {
    const t = S.timers.find(x => x.id === el.dataset.clock); if (!t) continue;
    const left = t.running ? t.ends_at - now : t.left;
    el.textContent = mmss(left); el.classList.toggle('over', left < 0);
  }
}

// ---- the shell as a module: its actions, keys and palette ------------------------------------
export default {
  id: 'shell', order: 0,
  actions: {
    page: el => app.setPage(el.dataset.v),
    playlist: el => app.send({ type: 'playlist_activate', id: el.value }),
    palette: openPalette,
    settings: () => openSettings(),
    closeSettings: () => setDlg.close(),
    pane: el => { pane = el.dataset.v; renderSettings(); },
    module: el => app.send({ type: 'module', id: el.dataset.v, on: el.checked }),
  },
  keys: {
    'mod+k': ['Command palette', openPalette],
    'mod+,': ['Settings', () => openSettings()],
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`shift+${n}`, [`Page ${n}`, () => { const p = app.pages()[n - 1]; if (p) app.setPage(p.id); }]])),
  },
  init() {
    const top = () => { renderTop(); renderBar(); renderSettings(); };
    app.subscribe('state', top); app.subscribe('library', top); app.subscribe('page', renderBar);
    app.subscribe('live', () => { if (app.S) { renderTop(); patch($('#pbStatus'), app.slot('status').join('')); } });
    app.subscribe('conn', ok => { conn = ok; if (app.S) renderTop(); else $('#boot').classList.toggle('offline', !ok); });
    app.subscribe('state', () => { if (!$('#boot').hidden) $('#boot').hidden = true; });
    setInterval(tick, 250);
    if (prefs.get('sidebar', true) === false) document.body.classList.add('no-sidebar');
  },
};
