// Project Framework, window side: engine state, the module registry and event routing.
//
// A module is a plain object registered with app.register(). All fields are optional except id:
//
//   id        'lights'; when the engine has a module with this id (S.modules), the operator can
//             turn it off in Settings › Modules and everything below disappears with it
//   title, icon, order
//   page      true: the module has a page in the bottom page bar
//   render()  the page's HTML; called on entering the page and on every engine update while visible
//   mount(el) or a page drawn by a component (Svelte, from packages/ui/svelte): called once with the
//             empty page element, returns a function that unmounts it. Takes over from render().
//   live()    fast updates while visible (audio level, light colours, ~10 a second), done by hand
//   liveRender ['live'] or ['lights']: simply re-render the page on those fast messages instead
//   actions   { name(el, event) }: run by data-act / data-change / data-input="id.name" in any markup
//   slots     { slotName: (...args) => html | item }: what this module adds to other modules' screens
//   keys      { 'ArrowRight': ['Next slide', fn], 'mod+l': [...] }: keyboard shortcuts
//   palette() [{ label, hint, run }]: entries for the ⌘K command palette
//   settings  { title, icon, render() }: a pane in Settings
//   init()    once, after every module is registered (dialogs, Web Audio...)
//   onState() on every state message, visible or not
//
// Modules never touch each other directly: they share app.S / app.L / app.LV and app.slot().

import { connect } from './ws.js';
import { $, $$, patch, prefs } from './kit.js';

export const app = {
  S: null,                                    // engine state (slides, layers, theme, modules...)
  L: { songs: [], playlists: { active: null, lists: [] }, media: [] },   // library
  LV: { mode: 'idle' },                       // live audio / AI status
  RGB: [],                                    // fixture colours
  lights: {},                                 // the last fast lighting message (colours, aim, beat, playbacks)
  modules: [],
  mod: {},
  page: prefs.get('page', null),             // the open page (null: the first one)
  brand: { name: 'App', logo: '' },           // set by the app: shown in the top bar and About
  pl: window.pl || null,                      // the desktop shell's bridge (file pickers, displays)
  send: () => {},
  listeners: { state: [], library: [], live: [], lights: [], page: [], conn: [] },

  register(m) { this.modules.push(m); this.mod[m.id] = m; this.modules.sort((a, b) => (a.order ?? 99) - (b.order ?? 99)); },
  on(id) {                                    // is this module turned on?
    const e = this.S?.modules?.find(x => x.id === id);
    return e ? e.on : !!this.mod[id];
  },
  active() { return this.modules.filter(m => this.on(m.id)); },
  pages() { return this.active().filter(m => m.page); },
  slot(name, ...args) { return this.active().filter(m => m.slots?.[name]).map(m => m.slots[name](...args)).filter(Boolean); },
  subscribe(topic, fn) { this.listeners[topic].push(fn); },

  // ---- library lookups shared by modules ----
  song(id) { return this.L.songs.find(s => s.id === id); },
  mediaItem(id) { return this.L.media.find(m => m.id === id); },
  playlist() { return this.L.playlists.lists.find(p => p.id === this.L.playlists.active) || this.L.playlists.lists[0]; },
  slideText(s, i) { return s?.sections.flatMap(x => x.slides).find(x => x.i === i)?.text || ''; },

  // ---- pages ----
  setPage(id) {
    if (!this.mod[id]?.page || !this.on(id)) return;
    this.page = id; prefs.set('page', id);
    this.render(true);
    this.listeners.page.forEach(f => f(id));
  },
  render(entered = false) {
    if (!this.S) return;
    if (!this.on(this.page) || !this.mod[this.page]?.page) this.page = this.pages()[0]?.id;
    document.body.dataset.page = this.page;
    const ws = $('#workspace');
    for (const m of this.pages()) {
      let el = $(`.page[data-page="${m.id}"]`, ws);
      if (!el && m.id === this.page) { el = document.createElement('section'); el.className = 'page'; el.dataset.page = m.id; ws.append(el); }
      if (!el) continue;
      const vis = m.id === this.page;
      if (el.hidden === vis) el.hidden = !vis;
      if (vis) {
        if (m.mount) { if (!el._unmount) { el.replaceChildren(); el._html = null; el._unmount = m.mount(el) || (() => {}); } }
        else patch(el, m.render());
        m.live?.();
        if (entered) el.classList.add('enter'), setTimeout(() => el.classList.remove('enter'), 220);
      }
    }
    for (const el of $$('.page', ws)) if (!this.on(el.dataset.page)) { el._unmount?.(); el.remove(); }   // a module was turned off
  },
};

// ---- engine messages ----------------------------------------------------------------------
function onMessage(m) {
  if (m.type === 'library') { app.L = m; if (!app.S) return; }
  else if (m.type === 'state') { m._skew = Date.now() / 1000 - m.now; app.S = m; app.modules.forEach(x => app.on(x.id) && x.onState?.()); }
  else if (m.type === 'live' || m.type === 'lights') {
    if (m.type === 'live') app.LV = m; else { app.lights = m; app.RGB = m.rgb; }
    const page = app.mod[app.page];
    if (page?.liveRender?.includes(m.type)) app.render(); else page?.live?.();
    app.listeners[m.type].forEach(f => f());
    return;
  }
  else return;
  app.render();
  app.listeners[m.type === 'library' ? 'library' : 'state'].forEach(f => f());
}

// ---- actions: data-act / data-change / data-input = "module.action" ----------------------
function run(attr, e) {
  const el = e.target.closest?.(`[${attr}]`);
  if (!el) return false;
  const [id, name] = el.getAttribute(attr).split('.');
  const fn = app.mod[id]?.actions?.[name];
  if (!fn) { console.warn('No action', el.getAttribute(attr)); return false; }
  fn(el, e);
  return true;
}
document.addEventListener('click', e => run('data-act', e));
document.addEventListener('dblclick', e => run('data-dbl', e));
document.addEventListener('change', e => { if (run('data-change', e) && e.target.type !== 'range' && e.target.closest('.side')) e.target.blur(); });
document.addEventListener('input', e => {
  const r = e.target;
  if (r.type === 'range') { const o = r.parentElement.querySelector('output'); if (o) o.textContent = r.value + (r.dataset.unit ?? '%'); }
  run('data-input', e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('[data-enter]')) { e.preventDefault(); const [id, n] = e.target.dataset.enter.split('.'); app.mod[id]?.actions?.[n]?.(e.target, e); }
  // keyboard users: Enter / Space on a focusable card or row clicks it
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act][tabindex]:not(button)')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
}, true);

// ---- keyboard shortcuts: modules declare them, this routes them ----------------------------
export function keyName(e) {
  const mod = e.metaKey || e.ctrlKey ? 'mod+' : '';
  const shift = e.shiftKey && (e.key.length > 1 || /^Digit/.test(e.code)) ? 'shift+' : '';
  const k = e.shiftKey && /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key;
  return mod + shift + (k.length === 1 && !e.shiftKey ? k.toLowerCase() : k);
}
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || e.altKey) return;
  const name = keyName(e);
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  if (typing && !name.startsWith('mod+')) return;
  if (name === 'Tab' && e.target !== document.body) return;          // Tab on a control still moves focus
  for (const m of app.active()) {
    const k = m.keys?.[name];
    if (k) { e.preventDefault(); k[1](e); return; }
  }
});

// ---- shared dialogs -----------------------------------------------------------------------
export function dialog(html) {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('click', e => { if (e.target === d) d.close(); });    // click outside closes
  return d;
}

const askDlg = dialog(`<form method="dialog" class="sheet narrow">
  <header><h2 data-r="title"></h2><p data-r="msg"></p></header>
  <div class="body" data-r="body"><input class="field" data-r="input" autocomplete="off"></div>
  <footer><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" data-r="ok" value="ok">OK</button></footer></form>`);
const r = n => askDlg.querySelector(`[data-r="${n}"]`);
export function ask({ title, message = '', value = '', placeholder = '', ok = 'OK', danger = false, input = true }) {
  return new Promise(resolve => {
    r('title').textContent = title; r('msg').textContent = message;
    r('body').hidden = !input;
    r('input').value = value; r('input').placeholder = placeholder;
    r('ok').textContent = ok; r('ok').classList.toggle('danger-fill', danger);
    askDlg.returnValue = '';
    askDlg.onclose = () => resolve(askDlg.returnValue === 'ok' ? (input ? r('input').value.trim() : true) : null);
    askDlg.showModal();
    if (input) setTimeout(() => r('input').select(), 30);
  });
}

export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, 4200);
}

export async function pickFiles(kind) {
  const pl = app.pl;
  if (pl) {
    if (kind === 'media') return pl.pickMedia();
    if (kind === 'audio') { const p = await pl.pickAudio(); return p ? [p] : []; }
    return pl.pickFiles({ title: 'Import songs', extensions: ['txt', 'xml'], multiple: true });
  }
  const p = await ask({ title: 'Full path of the file', message: 'In the desktop app this is a normal file picker.', placeholder: '/Users/…' });
  return p ? [p] : [];
}

// ---- start ------------------------------------------------------------------------------------
export function start() {
  if (app.pl) document.documentElement.classList.add(app.pl.shell || 'desktop');
  app.modules.forEach(m => m.init?.());
  app.send = connect(onMessage, ok => app.listeners.conn.forEach(f => f(ok)));
}
