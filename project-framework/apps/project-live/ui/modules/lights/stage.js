// Lights › the stage view: the rig drawn as light, 60 frames a second.
// The engine sends colour, brightness and aim 10 times a second; between those the renderer eases
// toward them (fast up, a touch slower down, like a real lamp), so beams sweep and flashes snap.
// One canvas draws everything with additive light: the wash on the back wall, haze beams, floor
// pools and their reflections, lens glow. The lamps on top are buttons: select, shift-select, arrange.
import { app } from '/framework/core.js';
import { $, $$, esc } from '/framework/kit.js';
import { G, profiles, select as setSel, ui } from './common.js';
import { tl } from './timeline.js';

const TRUSS = 0.1, FLOOR = 0.86;                      // as a share of the stage's height
const lampX = f => 0.04 + 0.92 * f.x;
const lampY = f => TRUSS + 0.08 * f.y;

export function stageView() {
  const g = G(), P = profiles();
  const key = g.fixtures.map(f => `${f.id}:${f.profile}:${f.x.toFixed(2)}:${f.y.toFixed(2)}`).join('|');
  const fx = g.fixtures.map(f => {
    const kind = P[f.profile]?.kind || 'par';
    return `<button type="button" class="bf ${kind}" data-f="${f.id}" data-act="lights.stageFixture" data-v="${f.id}"
        style="left:${(lampX(f) * 100).toFixed(2)}%;top:${(lampY(f) * 100).toFixed(2)}%;--d:${(0.75 + 0.45 * f.y).toFixed(2)}"
        title="${esc(f.name)}" aria-label="${esc(f.name)}"><i class="lamp"></i></button>`;
  }).join('');
  return `<div class="bstage ${ui.arrange ? 'arrange' : ''}" data-keep="bstage-${hash(key)}-${ui.arrange ? 'a' : ''}" data-act="lights.stageClear">
    <canvas class="bcanvas" aria-hidden="true"></canvas><div class="truss"></div>${fx}
    ${g.fixtures.length ? '' : '<p class="hint">Patch your fixtures on Setup › Patch</p>'}</div>`;
}

function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); }

// selection (kept in the DOM by hand: the stage is not re-rendered while it plays)
export function markSelection() {
  for (const el of $$('.bstage .bf')) el.classList.toggle('sel', ui.sel.has(Number(el.dataset.f)));
}

// ---- the renderer ---------------------------------------------------------------------------
const lamps = new Map();                              // fixture id -> { r, g, b, o, pan, tilt } as drawn now
let raf = 0, last = 0;

export function liveStage() {
  for (const el of $$('.bstage .bf')) el.style.setProperty('--o', (lamps.get(Number(el.dataset.f))?.o ?? 0).toFixed(3));
  if (!raf && $('.bcanvas')) { last = performance.now(); raf = requestAnimationFrame(frame); }
}

function target(g, L, k) {
  const c = L.rgb?.[k] || g.rgb?.[k] || [0, 0, 0], m = Math.max(...c);
  const p = L.pos?.[k] || [0.5, 0.5];
  return { r: m ? c[0] / m : 0, g: m ? c[1] / m : 0, b: m ? c[2] / m : 0, o: m / 255, pan: p[0], tilt: p[1] };
}

function ease(cur, to, dt) {
  const up = 1 - Math.exp(-dt / 0.03), down = 1 - Math.exp(-dt / 0.09), aim = 1 - Math.exp(-dt / 0.12);
  cur.o += (to.o - cur.o) * (to.o > cur.o ? up : down);
  for (const a of ['r', 'g', 'b']) cur[a] += (to[a] - cur[a]) * up;
  cur.pan += (to.pan - cur.pan) * aim;
  cur.tilt += (to.tilt - cur.tilt) * aim;
}

function frame(now) {
  const cv = $('.bcanvas'), g = G();
  if (!cv || !g || app.page !== 'lights') { raf = 0; return; }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const box = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const L = app.lights || {}, P = profiles();
  const fixtures = g.fixtures.map((f, k) => {
    const cur = lamps.get(f.id) || { r: 0, g: 0, b: 0, o: 0, pan: 0.5, tilt: 0.5 };
    ease(cur, target(g, L, k), dt);
    lamps.set(f.id, cur);
    return { f, kind: P[f.profile]?.kind || 'par', ...cur };
  });
  draw(cv.getContext('2d'), W, H, fixtures, now / 1000);
  raf = requestAnimationFrame(frame);
}

const rgba = (l, a) => `rgba(${Math.round(l.r * 255)},${Math.round(l.g * 255)},${Math.round(l.b * 255)},${Math.max(0, a).toFixed(3)})`;

function draw(c, W, H, fixtures, t) {
  // the room: a dark back wall, a floor in perspective
  c.globalCompositeOperation = 'source-over';
  const wall = c.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#050507'); wall.addColorStop(FLOOR - 0.02, '#0a0a0e'); wall.addColorStop(FLOOR, '#0d0d11'); wall.addColorStop(1, '#030304');
  c.fillStyle = wall; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(255,255,255,.035)'; c.lineWidth = 1;
  for (let i = -8; i <= 8; i++) {                           // floor boards toward the vanishing point
    c.beginPath(); c.moveTo(W / 2 + i * W * 0.02, H * FLOOR); c.lineTo(W / 2 + i * W * 0.16, H); c.stroke();
  }
  c.globalCompositeOperation = 'lighter';
  const floorY = H * FLOOR, s = H / 400;
  for (const l of fixtures) {                               // the wash each light throws on the back wall
    if (l.o < 0.01 || l.kind === 'strobe') continue;
    const x = lampX(l.f) * W, glow = c.createRadialGradient(x, floorY * 0.55, 0, x, floorY * 0.55, H * 0.55);
    glow.addColorStop(0, rgba(l, 0.10 * l.o)); glow.addColorStop(1, rgba(l, 0));
    c.fillStyle = glow; c.fillRect(x - H * 0.55, 0, H * 1.1, floorY);
  }
  for (const l of fixtures) {
    if (l.o < 0.005) continue;
    const x = lampX(l.f) * W, y = lampY(l.f) * H, d = 0.75 + 0.45 * l.f.y;
    if (l.kind === 'strobe') {                              // a strobe: a blinding panel and a room-filling flash
      const fl = c.createRadialGradient(x, y, 0, x, y, H * 0.9 * l.o);
      fl.addColorStop(0, `rgba(255,255,255,${0.55 * l.o})`); fl.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = fl; c.fillRect(0, 0, W, H);
      continue;
    }
    // where the beam lands: pars straight down, movers where pan and tilt point them
    const mover = l.kind === 'mover', sway = mover ? (l.pan - 0.5) * 1.4 : 0;
    const reach = mover ? 0.35 + 0.65 * l.tilt : 1;
    const ex = x + Math.tan(sway) * (floorY - y), ey = y + (floorY - y) * reach;
    const w0 = (mover ? 3 : 9) * s * d, w1 = (mover ? 26 : 70) * s * d * (mover ? reach : 1);
    for (const [k, a] of [[1.0, 0.16], [0.55, 0.22], [0.18, 0.35]]) {     // soft edge to bright core
      const beam = c.createLinearGradient(x, y, ex, ey);
      beam.addColorStop(0, rgba(l, a * l.o)); beam.addColorStop(1, rgba(l, a * 0.25 * l.o));
      c.fillStyle = beam;
      c.beginPath();
      c.moveTo(x - w0 * k, y); c.lineTo(x + w0 * k, y);
      c.lineTo(ex + w1 * k, ey); c.lineTo(ex - w1 * k, ey); c.closePath(); c.fill();
    }
    if (reach > 0.97) {                                     // the pool on the floor and its reflection
      const pr = w1 * 1.6, pool = c.createRadialGradient(ex, floorY, 0, ex, floorY, pr);
      pool.addColorStop(0, rgba(l, 0.55 * l.o)); pool.addColorStop(1, rgba(l, 0));
      c.fillStyle = pool;
      c.beginPath(); c.ellipse(ex, floorY, pr, pr * 0.22, 0, 0, 7); c.fill();
      const refl = c.createLinearGradient(0, floorY, 0, H);
      refl.addColorStop(0, rgba(l, 0.12 * l.o)); refl.addColorStop(1, rgba(l, 0));
      c.fillStyle = refl; c.fillRect(ex - w1 * 0.6, floorY, w1 * 1.2, H - floorY);
    }
    const lens = c.createRadialGradient(x, y + 4 * s, 0, x, y + 4 * s, 22 * s * d);   // the lens, glowing
    lens.addColorStop(0, `rgba(255,255,255,${0.9 * l.o})`); lens.addColorStop(0.25, rgba(l, 0.7 * l.o)); lens.addColorStop(1, rgba(l, 0));
    c.fillStyle = lens; c.fillRect(x - 24 * s * d, y - 20 * s * d, 48 * s * d, 48 * s * d);
  }
  // haze: slow drifting density over the beams
  c.globalCompositeOperation = 'source-over';
  const hz = c.createLinearGradient(0, 0, W, 0), ph = (t * 0.03) % 1;
  for (let i = 0; i <= 6; i++) hz.addColorStop(i / 6, `rgba(0,0,0,${(0.12 + 0.1 * Math.sin((i / 6 + ph) * Math.PI * 4)).toFixed(3)})`);
  c.fillStyle = hz; c.fillRect(0, 0, W, floorY);
}

// Arrange: drag a fixture along the truss (left / right) and up or down the stage (depth)
export function initArrange() {
  document.addEventListener('pointerdown', e => {
    const bf = ui.arrange && e.target.closest('.bstage .bf');
    if (!bf) return;
    e.preventDefault();
    const box = bf.parentElement.getBoundingClientRect();
    const at = ev => [Math.min(1, Math.max(0, ((ev.clientX - box.left) / box.width - 0.04) / 0.92)),
      Math.min(1, Math.max(0, ((ev.clientY - box.top) / box.height - TRUSS) / 0.08))];
    const move = ev => {
      const [x, y] = at(ev);
      bf.style.left = (lampX({ x }) * 100) + '%'; bf.style.top = (lampY({ y }) * 100) + '%'; bf.style.setProperty('--d', (0.75 + 0.45 * y).toFixed(2));
      const f = G().fixtures.find(q => q.id === Number(bf.dataset.f));
      if (f) { f.x = x; f.y = y; }                           // the beams follow while dragging
    };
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
