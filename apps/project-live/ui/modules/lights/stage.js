// Lights › the stage view: fixtures on a truss over a stage, throwing their real beams.
// Colour and brightness are the live output (10 a second); moving heads swing with pan and tilt.
import { app } from '/framework/core.js';
import { $$, esc } from '/framework/kit.js';
import { G, profiles, select as setSel, ui } from './common.js';
import { tl } from './timeline.js';

export function stageView() {
  const g = G(), P = profiles();
  const key = g.fixtures.map(f => `${f.id}:${f.profile}:${f.x.toFixed(2)}:${f.y.toFixed(2)}`).join('|');
  const fx = g.fixtures.map(f => {
    const kind = P[f.profile]?.kind || 'par';
    const depth = 0.75 + 0.45 * f.y;                        // further up the plot = further upstage = smaller
    return `<button type="button" class="bf ${kind}" data-f="${f.id}" data-act="lights.stageFixture" data-v="${f.id}"
        style="left:${(4 + 92 * f.x).toFixed(2)}%;top:${(8 + 8 * f.y).toFixed(2)}%;--d:${depth.toFixed(2)}" title="${esc(f.name)}">
        <i class="cone"></i><i class="pool"></i><i class="lamp"></i></button>`;
  }).join('');
  return `<div class="bstage ${ui.arrange ? 'arrange' : ''}" data-keep="bstage-${hash(key)}-${ui.arrange ? 'a' : ''}" data-act="lights.stageClear"><div class="haze"></div><div class="floor"></div><div class="truss"></div>${fx}
    ${g.fixtures.length ? '' : '<p class="hint">Patch your fixtures on Setup › Patch</p>'}</div>`;
}

function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); }

// selection (kept in the DOM by hand: the stage is not re-rendered while it plays)
export function markSelection() {
  for (const el of $$('.bstage .bf')) el.classList.toggle('sel', ui.sel.has(Number(el.dataset.f)));
}

export function liveStage() {
  const g = G(), L = app.lights || {};
  if (!g) return;
  const index = new Map(g.fixtures.map((f, k) => [f.id, k]));
  for (const el of $$('.bstage .bf')) {
    const k = index.get(Number(el.dataset.f));
    if (k == null) continue;
    const c = L.rgb?.[k] || g.rgb?.[k] || [0, 0, 0], m = Math.max(...c) || 1, o = Math.max(...c) / 255;
    el.style.setProperty('--c', `rgb(${c.map(v => Math.round(v / m * 255)).join(',')})`);
    el.style.setProperty('--o', o.toFixed(3));
    const pos = L.pos?.[k];
    if (pos && el.classList.contains('mover')) {
      el.style.setProperty('--pan', `${((pos[0] - 0.5) * 70).toFixed(1)}deg`);
      el.style.setProperty('--tilt', (0.45 + pos[1] * 0.75).toFixed(3));
    }
  }
}

// Arrange: drag a fixture along the truss (left / right) and up or down the stage (depth)
export function initArrange() {
  document.addEventListener('pointerdown', e => {
    const bf = ui.arrange && e.target.closest('.bstage .bf');
    if (!bf) return;
    e.preventDefault();
    const box = bf.parentElement.getBoundingClientRect();
    const at = ev => [Math.min(1, Math.max(0, ((ev.clientX - box.left) / box.width * 100 - 4) / 92)),
      Math.min(1, Math.max(0, (ev.clientY - box.top) / box.height * 2))];
    const move = ev => { const [x, y] = at(ev); bf.style.left = (4 + 92 * x) + '%'; bf.style.top = (8 + 8 * y) + '%'; bf.style.setProperty('--d', (0.75 + 0.45 * y).toFixed(2)); };
    const up = ev => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      const [x, y] = at(ev);
      app.send({ type: 'light_fixture', id: Number(bf.dataset.f), fields: { x, y } });
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
}

export const actions = {
  arrangeStage: () => { ui.arrange = !ui.arrange; app.render(); },
  stageClear: (el, e) => { if (!e.target.closest('.bf') && ui.sel.size) { setSel([]); markSelection(); } },
  stageFixture: (el, e) => {
    e.stopPropagation();
    if (ui.arrange) return;                                  // arranging: dragging, not selecting
    const id = Number(el.dataset.v), add = e.shiftKey || e.metaKey || e.ctrlKey;
    const next = new Set(add ? ui.sel : []);
    if (add && ui.sel.has(id)) next.delete(id); else next.add(id);
    ui.stem = null; tl.sel = null;                          // the inspector shows the programmer
    setSel([...next]);
    markSelection();
  },
};
