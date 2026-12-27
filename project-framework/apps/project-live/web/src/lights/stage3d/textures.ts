// Procedural textures for the stage: drawn on canvases at start-up, so nothing is downloaded and every
// surface gets a colour map, a roughness map and a normal map. Normals are computed from a height map
// (Sobel), so any pattern drawn as height becomes real surface relief under the lights.
import * as THREE from 'three';

type Draw = (x: CanvasRenderingContext2D, n: number, rnd: () => number) => void;
export type Surface = { map: THREE.Texture; roughnessMap: THREE.Texture; normalMap: THREE.Texture };

function rng(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
function canvas(n: number, draw: Draw, seed = 7) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  draw(c.getContext('2d')!, n, rng(seed));
  return c;
}
function tex(c: HTMLCanvasElement, repeat: number, color = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** A tangent-space normal map from a grey height canvas. */
export function normalFrom(h: HTMLCanvasElement, strength = 2) {
  const n = h.width, src = h.getContext('2d')!.getImageData(0, 0, n, n).data;
  const out = document.createElement('canvas'); out.width = out.height = n;
  const ctx = out.getContext('2d')!, img = ctx.createImageData(n, n), d = img.data;
  const at = (x: number, y: number) => src[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = -dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * n + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
function noise(x: CanvasRenderingContext2D, n: number, rnd: () => number, base: number, spread: number, dots = 9000) {
  x.fillStyle = `rgb(${base},${base},${base})`; x.fillRect(0, 0, n, n);
  for (let i = 0; i < dots; i++) { const v = base + (rnd() - 0.5) * spread; x.fillStyle = `rgba(${v},${v},${v},.5)`; x.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 2, 1 + rnd() * 2); }
}

const cache = new Map<string, Surface>();
function surface(key: string, repeat: number, color: Draw, height: Draw, rough: Draw, strength = 2): Surface {
  const k = key + repeat;
  if (!cache.has(k)) {
    const N = 512;
    cache.set(k, { map: tex(canvas(N, color), repeat, true), normalMap: tex(normalFrom(canvas(N, height), strength), repeat), roughnessMap: tex(canvas(N, rough), repeat) });
  }
  return cache.get(k)!;
}

/** The stage deck: black (marley), wood (planks), gloss (lacquered black), concrete. */
export function floor(kind: string, repeat = 4): Surface {
  if (kind === 'wood') return surface('wood', repeat,
    (x, n, r) => { for (let p = 0; p < 8; p++) { const v = 70 + r() * 35; x.fillStyle = `rgb(${v * 0.95},${v * 0.6},${v * 0.36})`; x.fillRect(0, p * n / 8, n, n / 8);
      for (let g = 0; g < 50; g++) { x.strokeStyle = `rgba(30,15,5,${0.08 + r() * 0.12})`; x.beginPath(); const y = p * n / 8 + r() * n / 8; x.moveTo(0, y); x.bezierCurveTo(n / 3, y + (r() - .5) * 8, 2 * n / 3, y + (r() - .5) * 8, n, y); x.stroke(); } } },
    (x, n) => { x.fillStyle = '#888'; x.fillRect(0, 0, n, n); x.fillStyle = '#222'; for (let p = 0; p <= 8; p++) x.fillRect(0, p * n / 8 - 1, n, 3); for (let p = 0; p < 8; p++) x.fillRect(((p * 197) % n), p * n / 8, 3, n / 8); },
    (x, n, r) => noise(x, n, r, 150, 60), 3);
  if (kind === 'concrete') return surface('concrete', repeat,
    (x, n, r) => noise(x, n, r, 95, 40, 30000), (x, n, r) => noise(x, n, r, 128, 90, 20000), (x, n, r) => noise(x, n, r, 215, 40), 1.2);
  if (kind === 'gloss') return surface('gloss', repeat,
    (x, n, r) => noise(x, n, r, 14, 8), (x, n, r) => noise(x, n, r, 128, 20, 3000), (x, n, r) => { noise(x, n, r, 40, 20); for (let i = 0; i < 60; i++) { x.strokeStyle = 'rgba(140,140,140,.25)'; x.beginPath(); const a = r() * n, b = r() * n; x.moveTo(a, b); x.lineTo(a + (r() - .5) * 80, b + (r() - .5) * 20); x.stroke(); } }, 0.6);
  return surface('black', repeat,
    (x, n, r) => noise(x, n, r, 22, 10), (x, n, r) => noise(x, n, r, 128, 40, 12000), (x, n, r) => noise(x, n, r, 170, 50), 1);
}
/** The back of the stage: black drape, curtain folds or brick. */
export function wall(kind: string, repeat = 3): Surface {
  if (kind === 'brick') return surface('brick', repeat,
    (x, n, r) => { x.fillStyle = '#2a1712'; x.fillRect(0, 0, n, n); const bh = n / 16, bw = n / 6; for (let row = 0; row < 16; row++) for (let c = -1; c < 7; c++) { const v = 55 + r() * 35; x.fillStyle = `rgb(${v * 1.2},${v * 0.55},${v * 0.42})`; x.fillRect(c * bw + (row % 2) * bw / 2 + 2, row * bh + 2, bw - 4, bh - 4); } },
    (x, n) => { x.fillStyle = '#ccc'; x.fillRect(0, 0, n, n); x.fillStyle = '#333'; const bh = n / 16, bw = n / 6; for (let row = 0; row <= 16; row++) { x.fillRect(0, row * bh - 2, n, 4); for (let c = -1; c < 7; c++) x.fillRect(c * bw + (row % 2) * bw / 2 - 2, row * bh, 4, bh); } },
    (x, n, r) => noise(x, n, r, 230, 30), 3);
  if (kind === 'curtain') return surface('curtain', repeat,
    (x, n) => { const g = x.createLinearGradient(0, 0, n, 0); for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, i % 2 ? '#1a0d10' : '#0b0507'); x.fillStyle = g; x.fillRect(0, 0, n, n); },
    (x, n) => { const g = x.createLinearGradient(0, 0, n, 0); for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, i % 2 ? '#fff' : '#000'); x.fillStyle = g; x.fillRect(0, 0, n, n); },
    (x, n, r) => noise(x, n, r, 240, 20), 5);
  return surface('drape', repeat, (x, n, r) => noise(x, n, r, 10, 6), (x, n, r) => noise(x, n, r, 128, 30, 6000), (x, n, r) => noise(x, n, r, 245, 10), 0.8);
}
/** Brushed aluminium for the truss. */
export const metal = () => surface('metal', 2,
  (x, n, r) => { noise(x, n, r, 175, 25); }, (x, n, r) => { x.fillStyle = '#808080'; x.fillRect(0, 0, n, n); for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(${r() > .5 ? 255 : 0},0,0,.05)`; x.fillRect(0, r() * n, n, 1); } },
  (x, n, r) => { x.fillStyle = '#5a5a5a'; x.fillRect(0, 0, n, n); for (let i = 0; i < 600; i++) { const v = 70 + r() * 80; x.fillStyle = `rgba(${v},${v},${v},.4)`; x.fillRect(0, r() * n, n, 1); } }, 0.5);
