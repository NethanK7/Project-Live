// Real-world materials for the stage: photoscanned PBR textures and an HDRI from Poly Haven (CC0,
// ui/assets3d/CREDITS.md), a clear-coat paint with metallic flakes for instruments, and scanned models.
// Everything loads in the background; surfaces show a plain colour until their scan arrives.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const BASE = '/ui/assets3d/';
const loader = new THREE.TextureLoader();
const images = new Map<string, { t: THREE.Texture; clones: THREE.Texture[] }>();

function load(file: string, color: boolean) {
  let e = images.get(file);
  if (!e) {
    const clones: THREE.Texture[] = [];
    const t = loader.load(BASE + 'tex/' + file, img => { for (const c of clones) { c.image = img.image; c.needsUpdate = true; } });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    images.set(file, e = { t, clones });
  }
  return e;
}
function repeat(e: { t: THREE.Texture; clones: THREE.Texture[] }, rx: number, ry: number) {
  const c = e.t.clone(); c.repeat.set(rx, ry);           // a clone shares the picture: only the tiling differs
  if (!e.t.image) { c.version = 0; e.clones.push(c); }      // clone() marks it for upload: wait for the picture instead
  return c;
}
export type Scan = 'wood' | 'blackdeck' | 'concrete' | 'rubber' | 'brick' | 'plaster' | 'leather' | 'metal';
/** A photoscanned surface (colour, normal, roughness), tiled `rx` × `ry` times. */
export function scanned(name: Scan, rx = 1, ry = rx) {
  return {
    map: repeat(load(`${name}_color.jpg`, true), rx, ry),
    normalMap: repeat(load(`${name}_normal.jpg`, false), rx, ry),
    roughnessMap: repeat(load(`${name}_rough.jpg`, false), rx, ry),
  };
}

/** The theatre HDRI as image-based light: soft ambient light and real reflections on every material. */
export function environment(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  new HDRLoader().load(BASE + 'theater_02_1k.hdr', hdr => {
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose(); pmrem.dispose();
  });
}

// ---- clear-coat paint with metallic flakes (drum shells, guitar bodies, the piano) ----
let flakes: THREE.CanvasTexture | null = null;
function flakeNormals() {                     // tiny random facets: each catches the light at its own angle
  if (flakes) return flakes;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d')!, img = x.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.55;
    img.data[i * 4] = (Math.cos(a) * r * 0.5 + 0.5) * 255; img.data[i * 4 + 1] = (Math.sin(a) * r * 0.5 + 0.5) * 255;
    img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  flakes = new THREE.CanvasTexture(c); flakes.wrapS = flakes.wrapT = THREE.RepeatWrapping; flakes.repeat.set(6, 6);
  return flakes;
}
export function flakePaint(color: THREE.ColorRepresentation, metal = 0.55) {
  return new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: 0.38, normalMap: flakeNormals(), normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 1, clearcoatRoughness: 0.04 });
}
export const chrome = () => new THREE.MeshStandardMaterial({ color: 0xe8e8ec, metalness: 1, roughness: 0.12 });
export const brass = () => new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 1, roughness: 0.32 });
export const blackMetal = () => new THREE.MeshStandardMaterial({ ...scanned('metal', 1), color: 0x2a2a2e, metalness: 0.85, roughness: 0.45 });
export const tolex = (rx = 1) => new THREE.MeshStandardMaterial({ ...scanned('leather', rx), color: 0x2b2b2e, roughness: 0.7 });
export const grilleCloth = () => new THREE.MeshStandardMaterial({ ...scanned('rubber', 4), color: 0x1c1c1e, roughness: 0.95 });
export const plastic = (c: THREE.ColorRepresentation = 0x18181b) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.2 });

// ---- scanned models ----
const gltf = new GLTFLoader(), models = new Map<string, Promise<THREE.Object3D>>();
/** A scanned model (loaded once), placed into `into` when it arrives. */
export function model(path: string, into: THREE.Object3D, scale = 1, shadows = true) {
  if (!models.has(path)) models.set(path, gltf.loadAsync(BASE + path).then(g => g.scene));
  models.get(path)!.then(m => {
    const c = m.clone(true); c.scale.setScalar(scale);
    c.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = shadows; });
    into.add(c);
  }).catch(() => {});
}
