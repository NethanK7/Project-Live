// The 3D stage: the room and everything on it (from the saved Stage), and every fixture as a lamp with
// a real spotlight, a volumetric beam in haze and a glowing lens. Physically based materials with
// generated normal maps, soft shadows, a planar reflection in the deck, LED walls that show the live
// look or the lyric on air, and bloom on everything emissive. Plain Three.js: Stage3D.svelte owns one.
//
// Metres: x across (0 = centre), y up from the floor, z toward the audience (0 = middle of the deck).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Stage, StageObj } from './presets';
import { floor as floorSurface, metal, wall as wallSurface } from './textures';

export type Fix = { id: number; name: string; x: number; y: number; kind: string; pos: number[] | null; rot: number[] | null };
export type Live = { r: number; g: number; b: number; o: number; pan: number; tilt: number };
export type Quality = 'high' | 'medium' | 'low';
export type Picked = { kind: 'fixture' | 'object'; id: string | number } | null;
export type Moved = { kind: 'fixture' | 'object'; id: string | number; pos: [number, number, number]; rot: [number, number]; scale: [number, number, number] };
export type LedFeed = { colors: [number, number, number][]; beat: number; text: string; title: string };
export type Tool = 'select' | 'translate' | 'rotate' | 'scale';

const MAX_SPOTS = 32;        // shortcut: only the first 32 fixtures cast real light (beams still draw); a deferred renderer would lift this
const MAX_SHADOWS = 6;       // soft shadows are costly: the first movers (then pars) cast them
const DEG = Math.PI / 180;

/** Where a fixture hangs when it has not been placed yet: across the top truss, by its plot position. */
export function defaultPos(f: { x: number; y: number }, st: Stage): [number, number, number] {
  const top = Math.max(st.deck + 4.5, ...st.objects.filter(o => o.type === 'truss').map(o => o.y));
  return [(f.x - 0.5) * st.width * 0.9, top - 0.35, -st.depth / 2 + 0.8 + f.y * (st.depth - 1.6)];
}
/** A position back to the 2D plot (0..1), kept for the console's EQ order and older views. */
export const toPlot = (p: number[], st: Stage) => ({ x: Math.min(1, Math.max(0, p[0] / (st.width * 0.9) + 0.5)), y: Math.min(1, Math.max(0, (p[2] + st.depth / 2 - 0.8) / Math.max(0.1, st.depth - 1.6))) });

// ---- the beam: a cone drawn as light in haze -------------------------------------------------------
const beamVert = /* glsl */`
  varying float vAlong; varying vec3 vN; varying vec3 vView; varying vec3 vWorld;
  void main() {
    vAlong = -position.y;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(normalMatrix * normal);
    vec4 mv = viewMatrix * w;
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const beamFrag = /* glsl */`
  uniform vec3 color; uniform float intensity; uniform float time; uniform float haze;
  varying float vAlong; varying vec3 vN; varying vec3 vView; varying vec3 vWorld;
  float n3(vec3 p) { return sin(p.x * 1.7 + time * .55) * sin(p.y * 1.3 - time * .4) * sin(p.z * 1.9 + time * .3); }
  void main() {
    float edge = pow(abs(dot(vN, vView)), 2.2);
    float fall = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.25);
    float h = haze * (0.75 + 0.25 * n3(vWorld * 0.9));
    gl_FragColor = vec4(color * intensity * edge * fall * h, 1.0);
  }`;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.85)'); g.addColorStop(0.45, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Lamp = { f: Fix; root: THREE.Group; head: THREE.Object3D; body: THREE.Mesh[]; beam?: THREE.Mesh; spot?: THREE.SpotLight; point?: THREE.PointLight;
  lens: THREE.Sprite; panel?: THREE.Mesh; cur: Live };
type Led = { o: StageObj; mesh: THREE.Mesh; canvas: HTMLCanvasElement; small: HTMLCanvasElement; tex: THREE.CanvasTexture; screen: boolean };

export class Rig3D {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; controls: OrbitControls;
  composer: EffectComposer; bloom: UnrealBloomPass; gizmo: TransformControls;
  stage: Stage = { preset: 'club', width: 12, depth: 8, deck: 0.6, floor: 'gloss', wall: 'curtain', haze: 0.6, objects: [] };
  env = new THREE.Group(); rigGroup = new THREE.Group();
  lamps: Lamp[] = []; leds: Led[] = []; things = new Map<string, THREE.Object3D>(); hitboxes: THREE.Object3D[] = [];
  glow = glowTexture(); beamMats: THREE.ShaderMaterial[] = []; reflector: Reflector | null = null;
  raycaster = new THREE.Raycaster(); quality: Quality = 'high'; picked: Picked = null; box: THREE.BoxHelper | null = null;
  camTo: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null; ledClock = 0;
  onMove: (m: Moved) => void = () => {};
  house = new THREE.Group(); grid: THREE.GridHelper | null = null; media = new Map<string, HTMLVideoElement | HTMLImageElement>();
  dragging = false;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.camera = new THREE.PerspectiveCamera(42, 2, 0.1, 200);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2; this.controls.maxDistance = 60;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.scene.background = new THREE.Color(0x020203);
    this.scene.fog = new THREE.FogExp2(0x020203, 0.022);
    this.scene.add(new THREE.HemisphereLight(0x1c2030, 0x050505, 0.3));
    // house and work lights: soft, shadowless, so the set can be seen while planning (0 in a show)
    this.house.add(new THREE.HemisphereLight(0xdfe6ff, 0x26221e, 1));
    const key = new THREE.DirectionalLight(0xfff1e0, 1); key.position.set(6, 12, 14); this.house.add(key);
    const fill = new THREE.DirectionalLight(0xdbe4ff, 0.5); fill.position.set(-10, 8, 6); this.house.add(fill);
    this.scene.add(this.house); this.setHouse(0);
    this.scene.add(this.env, this.rigGroup);
    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.setTranslationSnap(0.05); this.gizmo.setRotationSnap(5 * DEG); this.gizmo.setSize(0.8);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', e => { this.controls.enabled = !e.value; this.dragging = !!e.value; if (!e.value) this.commit(); });
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.7, 0.5, 0.62);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.setStage(this.stage);
    this.view('front', true);
  }

  setHouse(v: number) {
    this.house.visible = v > 0.001;
    const [hemi, key, fill] = this.house.children as [THREE.HemisphereLight, THREE.DirectionalLight, THREE.DirectionalLight];
    hemi.intensity = 3.2 * v; key.intensity = 4 * v; fill.intensity = 2 * v;     // stage paint is near-black: work lights must be strong
  }
  setGrid(on: boolean) {
    if (this.grid) { this.scene.remove(this.grid); this.grid.dispose(); this.grid = null; }
    if (!on) return;
    const n = Math.ceil(Math.max(this.stage.width, this.stage.depth) + 8);
    this.grid = new THREE.GridHelper(n, n, 0x3b82f6, 0x2a2f3a);
    (this.grid.material as THREE.Material).transparent = true; (this.grid.material as THREE.Material).opacity = 0.35;
    this.grid.position.y = this.stage.deck + 0.012; this.scene.add(this.grid);
  }
  /** Where the pointer meets the deck (or the venue floor off the stage): for dropping things. */
  floorPoint(clientX: number, clientY: number): [number, number, number] | null {
    const r = this.canvas.getBoundingClientRect(), p = new THREE.Vector3();
    this.raycaster.setFromCamera(new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -(clientY - r.top) / r.height * 2 + 1), this.camera);
    if (!this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.stage.deck), p)) return null;
    const on = Math.abs(p.x) <= this.stage.width / 2 && Math.abs(p.z) <= this.stage.depth / 2;
    if (!on && !this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
    return [Math.round(p.x * 20) / 20, on ? this.stage.deck : 0, Math.round(p.z * 20) / 20];
  }
  focus(p: Picked) {
    const r = this.root(p);
    if (!r) return;
    const c = new THREE.Box3().setFromObject(r).getCenter(new THREE.Vector3()), off = this.camera.position.clone().sub(this.controls.target).setLength(Math.max(4, this.camera.position.distanceTo(this.controls.target) * 0.6));
    this.camTo = { pos: c.clone().add(off), target: c };
  }

  setQuality(q: Quality) {
    if (q === this.quality) return;
    this.quality = q;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.setStage(this.stage, true);
    this.setRig(this.lamps.map(l => l.f));
  }

  // ---- the room and everything on the stage --------------------------------------------------------
  setStage(st: Stage, force = false) {
    if (!force && JSON.stringify(st) === JSON.stringify(this.stage) && this.env.children.length) return;
    this.stage = st;
    this.gizmo.detach();
    for (const c of [...this.env.children]) { this.env.remove(c); c.traverse(o => { (o as any).geometry?.dispose?.(); }); }
    this.reflector?.dispose(); this.reflector = null;
    this.leds.forEach(l => l.tex.dispose()); this.leds = []; this.things.clear();
    this.hitboxes = this.hitboxes.filter(h => h.userData.kind === 'fixture');
    const E = this.env, W = st.width, D = st.depth, H = st.deck, high = this.quality === 'high', shadows = this.quality !== 'low';
    this.scene.fog = new THREE.FogExp2(0x020203, 0.012 + st.haze * 0.02);
    // the venue floor and the walls around
    const ground = floorSurface('concrete', 18);
    const venue = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ ...ground, color: 0x3a3a3e, roughness: 0.9 }));
    venue.rotation.x = -Math.PI / 2; venue.receiveShadow = shadows; E.add(venue);
    // the deck: sides, and a top that is partly see-through over a mirror (a lacquered stage floor)
    const deckSides = new THREE.Mesh(new THREE.BoxGeometry(W, Math.max(0.01, H), D), new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.6, metalness: 0.2 }));
    deckSides.position.set(0, H / 2, 0); deckSides.receiveShadow = shadows; deckSides.castShadow = shadows; E.add(deckSides);
    const s = floorSurface(st.floor, Math.max(2, Math.round(W / 3)));
    const gloss = { gloss: 0.62, black: 0.82, wood: 0.86, concrete: 0.95 }[st.floor] ?? 0.85;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ ...s, roughness: 1, metalness: 0.05,
      transparent: high, opacity: high ? gloss : 1, normalScale: new THREE.Vector2(0.6, 0.6) }));
    top.rotation.x = -Math.PI / 2; top.position.y = H + 0.004; top.receiveShadow = shadows; E.add(top);
    if (high) {
      this.reflector = new Reflector(new THREE.PlaneGeometry(W, D), { clipBias: 0.003, textureWidth: 1024, textureHeight: 1024, color: 0x8a8a8a });
      this.reflector.rotation.x = -Math.PI / 2; this.reflector.position.y = H + 0.001; E.add(this.reflector);
    }
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666 }));
    lip.position.set(0, H + 0.015, D / 2); E.add(lip);
    // the back wall
    if (st.wall === 'led') this.ledPanel({ id: '_wall', type: 'led', name: 'Back wall', x: 0, y: H, z: -D / 2 - 0.4, w: W + 4, h: 8, d: 0.2, ry: 0, content: 'look' }, E);
    else {
      const ws = wallSurface(st.wall, st.wall === 'brick' ? 6 : 4);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 16, 18), new THREE.MeshStandardMaterial({ ...ws, roughness: 1, normalScale: new THREE.Vector2(1.5, 1.5) }));
      back.position.set(0, 9, -D / 2 - 0.6); back.receiveShadow = shadows; E.add(back);
    }
    for (const o of st.objects) this.addThing(o);
    this.select(this.picked);
  }

  addThing(o: StageObj) {
    const shadows = this.quality !== 'low', tint = (d: number) => new THREE.Color(o.color || d);
    const g = new THREE.Group(); g.position.set(o.x, o.y, o.z); g.rotation.y = o.ry * DEG; g.userData = { kind: 'object', id: o.id };
    if (o.type === 'truss') g.add(this.truss(o.w, o.color));
    else if (o.type === 'tower') { const t = this.truss(o.h, o.color); t.rotation.z = Math.PI / 2; t.position.y = o.h / 2; g.add(t);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.04, 0.8), new THREE.MeshStandardMaterial({ color: tint(0x222226), metalness: 0.6, roughness: 0.5 })); base.position.y = 0.02; g.add(base); }
    else if (o.type === 'ring') g.add(this.ring(o.w / 2, o.color));
    else if (o.type === 'steps') {
      const n = Math.max(2, Math.round(o.h / 0.18)), mat = new THREE.MeshStandardMaterial({ ...floorSurface('black', 1), color: tint(0x1a1a1e), roughness: 0.7 });
      for (let i = 0; i < n; i++) {                     // the low step faces the audience (+z)
        const h = o.h * (i + 1) / n, m = new THREE.Mesh(new THREE.BoxGeometry(o.w, h, o.d / n), mat);
        m.position.set(0, h / 2, o.d / 2 - o.d / n * (i + 0.5)); m.castShadow = m.receiveShadow = shadows; g.add(m);
      }
    } else if (o.type === 'column') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(o.w / 2, o.w / 2, o.h, 32), new THREE.MeshStandardMaterial({ ...wallSurface('brick', 1), color: tint(0xb0aaa0), roughness: 0.8 }));
      m.position.y = o.h / 2; m.castShadow = m.receiveShadow = shadows; g.add(m);
    } else if (o.type === 'flat') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), new THREE.MeshStandardMaterial({ ...wallSurface('black', 2), color: tint(0x2a2a30), roughness: 0.9 }));
      m.position.y = o.h / 2; m.castShadow = m.receiveShadow = shadows; g.add(m);
    } else if (o.type === 'keys') {
      const black = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.5 }), stand = new THREE.Mesh(new THREE.BoxGeometry(o.w * 0.9, 0.04, 0.05), black);
      stand.position.y = o.h * 0.85; g.add(stand);
      for (const x of [-0.4, 0.4]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, o.h * 0.85, 0.5), black); leg.position.set(x * o.w, o.h * 0.42, 0); leg.rotation.x = 0.0; g.add(leg); }
      const kb = new THREE.Mesh(new THREE.BoxGeometry(o.w, 0.1, 0.35), new THREE.MeshStandardMaterial({ color: tint(0x1d1d22), roughness: 0.35, metalness: 0.3 })); kb.position.y = o.h * 0.9; kb.castShadow = shadows; g.add(kb);
      const keys = new THREE.Mesh(new THREE.BoxGeometry(o.w * 0.92, 0.012, 0.14), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 })); keys.position.set(0, o.h * 0.9 + 0.056, 0.08); g.add(keys);
    }
    else if (o.type === 'led' || o.type === 'screen') { this.ledPanel(o, g, true); }
    else if (o.type === 'riser') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), new THREE.MeshStandardMaterial({ ...floorSurface('black', 2), color: tint(0xffffff), roughness: 0.8 }));
      m.position.y = o.h / 2; m.castShadow = m.receiveShadow = shadows; g.add(m);
    } else if (o.type === 'drums') g.add(this.drums(o, shadows));
    else if (o.type === 'person') g.add(this.person(o.h, shadows));
    else if (o.type === 'speaker') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), new THREE.MeshStandardMaterial({ color: tint(0x111113), roughness: 0.85 }));
      m.position.y = o.h / 2; m.castShadow = m.receiveShadow = shadows; g.add(m);
      const grill = new THREE.Mesh(new THREE.PlaneGeometry(o.w * 0.86, o.h * 0.9), new THREE.MeshStandardMaterial({ ...wallSurface('black', 6), color: 0x222226, roughness: 1 }));
      grill.position.set(0, o.h / 2, o.d / 2 + 0.002); g.add(grill);
    }
    const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.3, o.w), Math.max(0.3, o.h), Math.max(0.3, o.d)), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = o.type === 'truss' || o.type === 'ring' ? 0 : o.h / 2; hit.userData = { kind: 'object', id: o.id }; g.add(hit); this.hitboxes.push(hit);
    this.env.add(g); this.things.set(o.id, g);
  }

  truss(len: number, color?: string | null) {
    const g = new THREE.Group(), h = 0.15, m = metal(), steel = new THREE.MeshStandardMaterial({ ...m, color: new THREE.Color(color || 0xb8bcc4), metalness: 0.95, roughness: 0.6 });
    for (const [y, z] of [[h, h], [h, -h], [-h, h], [-h, -h]]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, len, 8), steel);
      c.rotation.z = Math.PI / 2; c.position.set(0, y, z); g.add(c);
    }
    const pts: number[] = [];
    for (let x = -len / 2, k = 0; x < len / 2 - 0.3; x += 0.3, k++)
      for (const [a, b] of [[[h, h], [-h, h]], [[h, -h], [-h, -h]], [[h, h], [h, -h]], [[-h, h], [-h, -h]]]) {
        const s = k % 2 ? 1 : 0;
        pts.push(x + 0.3 * s, a[0], a[1], x + 0.3 * (1 - s), b[0], b[1]);
      }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(color || 0x8a8d94) })));
    return g;
  }
  ring(r: number, color?: string | null) {
    const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ ...metal(), color: new THREE.Color(color || 0xb8bcc4), metalness: 0.95, roughness: 0.6 });
    for (const [y, dr] of [[0.15, 0.15], [0.15, -0.15], [-0.15, 0.15], [-0.15, -0.15]]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r + dr, 0.024, 6, 96), steel); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t);
    }
    const pts: number[] = [], n = Math.round(r * 2 * Math.PI / 0.3);
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2;
      for (const dr of [0.15, -0.15]) pts.push(Math.cos(a) * (r + dr), 0.15, Math.sin(a) * (r + dr), Math.cos(b) * (r + dr), -0.15, Math.sin(b) * (r + dr)); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(color || 0x8a8d94) })));
    return g;
  }
  drums(o: StageObj, shadows: boolean) {
    const g = new THREE.Group(), shell = new THREE.MeshStandardMaterial({ color: 0x5a0f14, roughness: 0.25, metalness: 0.3 }), chrome = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 1, roughness: 0.2 });
    const drum = (r: number, h: number, x: number, y: number, z: number, tilt = 0, mat = shell) => {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), mat); d.position.set(x, y, z); d.rotation.x = tilt; d.castShadow = shadows; g.add(d);
    };
    drum(0.3, 0.45, 0, 0.32, 0, Math.PI / 2); drum(0.18, 0.16, -0.4, 0.68, 0.15); drum(0.2, 0.18, 0.42, 0.62, 0.1); drum(0.22, 0.4, 0.6, 0.3, 0.45);
    drum(0.28, 0.012, 0.8, 1.05, -0.1, 0.2, chrome); drum(0.24, 0.012, -0.75, 1.0, -0.15, -0.2, chrome); drum(0.17, 0.012, -0.6, 0.85, 0.4, 0, chrome);
    g.scale.setScalar(o.w / 1.6);
    return g;
  }
  person(h: number, shadows: boolean) {
    const g = new THREE.Group(), skin = new THREE.MeshStandardMaterial({ color: 0x24242a, roughness: 0.7 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, h - 0.62, 6, 14), skin); body.position.y = h / 2 - 0.05; body.castShadow = shadows; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), skin); head.position.y = h + 0.02; head.castShadow = shadows; g.add(head);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, h * 0.85, 6), new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 1, roughness: 0.3 }));
    stand.position.set(0, h * 0.42, 0.42); g.add(stand);
    return g;
  }
  ledPanel(o: StageObj, parent: THREE.Object3D, local = false) {
    const screen = o.type === 'screen';
    const small = document.createElement('canvas'); small.width = Math.max(16, Math.round(o.w * (screen ? 64 : 16))); small.height = Math.max(9, Math.round(o.h * (screen ? 64 : 16)));
    const canvas = document.createElement('canvas'); canvas.width = Math.min(1024, small.width * (screen ? 1 : 6)); canvas.height = Math.min(1024, small.height * (screen ? 1 : 6));
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(o.w + 0.08, o.h + 0.08, o.d), new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.5, metalness: 0.4 }));
    frame.position.set(local ? 0 : o.x, (local ? 0 : o.y) + o.h / 2, local ? 0 : o.z); frame.castShadow = this.quality !== 'low'; parent.add(frame);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false, color: new THREE.Color(1.6, 1.6, 1.6) }));   // brighter than white: it blooms
    face.position.set(0, 0, o.d / 2 + 0.003); frame.add(face);
    this.leds.push({ o, mesh: face, canvas, small, tex, screen });
  }

  // ---- the rig ------------------------------------------------------------------------------------------
  setRig(fixtures: Fix[]) {
    const old = new Map(this.lamps.map(l => [l.f.id, l.cur]));
    for (const c of [...this.rigGroup.children]) { this.rigGroup.remove(c); c.traverse(o => { (o as any).geometry?.dispose?.(); }); }
    this.beamMats.forEach(m => m.dispose());
    this.lamps = []; this.beamMats = [];
    this.hitboxes = this.hitboxes.filter(h => h.userData.kind === 'object');
    const dark = new THREE.MeshStandardMaterial({ color: 0x17171c, roughness: 0.4, metalness: 0.7 });
    const order = [...fixtures].sort((a, b) => (a.kind === 'mover' ? 0 : 1) - (b.kind === 'mover' ? 0 : 1));
    const shadowIds = new Set(order.filter(f => f.kind !== 'strobe' && f.kind !== 'fx').slice(0, MAX_SHADOWS).map(f => f.id));
    fixtures.forEach((f, k) => {
      const root = new THREE.Group(); root.position.fromArray(f.pos ?? defaultPos(f, this.stage));
      if (f.rot) root.rotation.set(f.rot[0] * DEG, f.rot[1] * DEG, 0, 'YXZ');
      root.userData = { kind: 'fixture', id: f.id };
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.1), dark); clamp.position.y = 0.26; root.add(clamp);
      const head = new THREE.Group(); root.add(head);
      const body: THREE.Mesh[] = [], mat = dark.clone();
      let angle = 0.28, lensY = -0.2;
      if (f.kind === 'mover') {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.32), mat); base.position.y = 0.1; root.add(base); body.push(base);
        const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.07), mat); yoke.position.set(0, -0.12, 0); head.add(yoke);
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.42, 24), mat); can.position.y = -0.25; head.add(can); body.push(can);
        angle = 0.1; lensY = -0.47;
      } else if (f.kind === 'strobe') {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.18, 0.14), mat); box.position.y = -0.04; head.add(box); body.push(box);
        head.rotation.x = 0.9;
      } else {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.3, 24), mat); can.position.y = -0.05; head.add(can); body.push(can);
        if (!f.rot) head.rotation.x = f.y > 0.5 ? 0.3 : -0.3;                // unplaced pars lean toward the band (front) or the crowd (back)
        lensY = -0.21;
        if (f.kind === 'dimmer') angle = 0.35;
        if (f.kind === 'fx') angle = 0;
      }
      for (const b of body) b.castShadow = false;
      const lens = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      lens.scale.setScalar(f.kind === 'strobe' ? 1.1 : f.kind === 'mover' ? 0.5 : 0.6); lens.position.y = lensY; head.add(lens);
      let beam, spot, point, panel;
      if (f.kind === 'strobe') {
        panel = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        panel.position.set(0, -0.04, 0.071); head.add(panel);
        point = new THREE.PointLight(0xffffff, 0, 18, 1.6); point.position.set(0, -0.1, 0.5); head.add(point);
      } else if (angle > 0) {
        const m = new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color() }, intensity: { value: 0 }, time: { value: 0 }, haze: { value: 1 } },
          vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        this.beamMats.push(m);
        const geo = new THREE.CylinderGeometry(0.008, Math.tan(angle), 1, 40, 1, true); geo.translate(0, -0.5, 0);
        beam = new THREE.Mesh(geo, m); beam.position.y = lensY; beam.frustumCulled = false; head.add(beam);
        if (k < MAX_SPOTS) {
          spot = new THREE.SpotLight(0xffffff, 0, 40, angle * 1.15, 0.5, 1.3);
          spot.position.y = lensY; head.add(spot);
          const tgt = new THREE.Object3D(); tgt.position.set(0, lensY - 1, 0); head.add(tgt); spot.target = tgt;
          if (shadowIds.has(f.id) && this.quality !== 'low') {
            spot.castShadow = true; spot.shadow.mapSize.set(512, 512); spot.shadow.bias = -0.0004; spot.shadow.radius = 6; spot.shadow.blurSamples = 10;
            spot.shadow.camera.near = 0.3; spot.shadow.camera.far = 40;
          }
        }
      }
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = -0.1; hit.userData = { kind: 'fixture', id: f.id }; root.add(hit); this.hitboxes.push(hit);
      this.rigGroup.add(root);
      this.lamps.push({ f, root, head, body, beam, spot, point, lens, panel, cur: old.get(f.id) || { r: 0, g: 0, b: 0, o: 0, pan: 0.5, tilt: 0.5 } });
    });
    this.select(this.picked);
  }

  // ---- picking, selection and the gizmo (the Stage designer) -------------------------------------------
  root(p: Picked): THREE.Object3D | null {
    if (!p) return null;
    return p.kind === 'fixture' ? this.lamps.find(l => l.f.id === p.id)?.root ?? null : this.things.get(String(p.id)) ?? null;
  }
  select(p: Picked, gizmo: false | 'translate' | 'rotate' | 'scale' = false) {
    this.picked = p;
    if (this.box) { this.scene.remove(this.box); this.box.dispose(); this.box = null; }
    const r = this.root(p);
    if (r) { this.box = new THREE.BoxHelper(r, 0x0a84ff); this.scene.add(this.box); }
    if (gizmo === 'scale' && p?.kind === 'fixture') gizmo = 'translate';       // fixtures have their real size
    if (r && gizmo) { this.gizmo.attach(r); this.gizmo.setMode(gizmo); this.gizmo.showY = !(gizmo === 'rotate' && p?.kind === 'object'); this.gizmo.showX = this.gizmo.showZ = gizmo !== 'rotate' || p?.kind === 'fixture'; }
    else this.gizmo.detach();
  }
  commit() {
    const p = this.picked, r = this.root(p);
    if (!p || !r) return;
    const e = new THREE.Euler().setFromQuaternion(r.quaternion, 'YXZ');
    this.onMove({ kind: p.kind, id: p.id, pos: [r.position.x, r.position.y, r.position.z].map(v => Math.round(v * 1000) / 1000) as [number, number, number],
      rot: [Math.round(e.x / DEG * 10) / 10, Math.round(e.y / DEG * 10) / 10], scale: [r.scale.x, r.scale.y, r.scale.z] });
    r.scale.set(1, 1, 1);                              // sizes are kept in w / h / d: the stage is rebuilt at the new size
  }
  pick(clientX: number, clientY: number): Picked {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -(clientY - r.top) / r.height * 2 + 1), this.camera);
    const hit = this.raycaster.intersectObjects(this.hitboxes, false)[0];
    return hit ? { kind: hit.object.userData.kind, id: hit.object.userData.id } : null;
  }
  screen(p: Picked) {
    const r = this.root(p);
    if (!r) return null;
    const v = r.getWorldPosition(new THREE.Vector3()).project(this.camera), b = this.canvas.getBoundingClientRect();
    return v.z < 1 ? { x: (v.x + 1) / 2 * b.width, y: (1 - v.y) / 2 * b.height } : null;
  }
  showSelection(ids: Set<number>) {           // the programmer's selection, outlined in the show view
    for (const l of this.lamps) for (const b of l.body) (b.material as THREE.MeshStandardMaterial).emissive.setHex(ids.has(l.f.id) ? 0x0a3a80 : 0);
  }

  // ---- one frame ------------------------------------------------------------------------------------------
  frame(dt: number, t: number, target: (id: number, k: number) => Live, feed: () => LedFeed) {
    const up = 1 - Math.exp(-dt / 0.03), down = 1 - Math.exp(-dt / 0.09), aim = 1 - Math.exp(-dt / 0.12);
    for (const m of this.beamMats) { m.uniforms.time.value = t; m.uniforms.haze.value = 0.4 + this.stage.haze; }
    const col = new THREE.Color(), white = new THREE.Color(1, 1, 1), p = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion();
    this.lamps.forEach((l, k) => {
      const to = target(l.f.id, k), c = l.cur;
      c.o += (to.o - c.o) * (to.o > c.o ? up : down);
      c.r += (to.r - c.r) * up; c.g += (to.g - c.g) * up; c.b += (to.b - c.b) * up;
      c.pan += (to.pan - c.pan) * aim; c.tilt += (to.tilt - c.tilt) * aim;
      col.setRGB(c.r, c.g, c.b);
      const o = Math.max(0, c.o);
      if (l.f.kind === 'mover') l.head.rotation.set(-(1 - c.tilt) * 1.25, 0, (c.pan - 0.5) * 1.4, 'ZXY');
      l.lens.material.color.copy(col).lerp(white, 0.35).multiplyScalar(o);
      l.lens.material.opacity = Math.min(1, o * 1.4);
      if (l.beam) {
        const m = l.beam.material as THREE.ShaderMaterial;
        m.uniforms.color.value.copy(col); m.uniforms.intensity.value = o * (l.f.kind === 'mover' ? 1.1 : 0.75);
        l.beam.getWorldPosition(p); d.set(0, -1, 0).applyQuaternion(l.beam.getWorldQuaternion(q));
        const floorY = Math.abs(p.x) < this.stage.width / 2 && Math.abs(p.z) < this.stage.depth / 2 ? this.stage.deck : 0;
        const len = d.y < -0.05 ? Math.min(30, (p.y - floorY) / -d.y) : 30;
        l.beam.scale.setScalar(len); l.beam.visible = o > 0.004;
      }
      if (l.spot) { l.spot.color.copy(col); l.spot.intensity = o * (l.f.kind === 'mover' ? 520 : 380); }
      if (l.point) l.point.intensity = o * 80;
      if (l.panel) (l.panel.material as THREE.MeshBasicMaterial).color.setScalar(0.08 + o * 3);
    });
    if ((this.ledClock += dt) > 1 / 30 && this.leds.length) { this.ledClock = 0; this.drawLeds(feed(), t); }
    if (this.camTo) {
      const a = 1 - Math.exp(-dt / 0.18);
      this.camera.position.lerp(this.camTo.pos, a); this.controls.target.lerp(this.camTo.target, a);
      if (this.camera.position.distanceTo(this.camTo.pos) < 0.02) this.camTo = null;
    }
    this.box?.update();
    this.controls.update();
    this.composer.render(dt);
  }

  // LED walls: drawn at their pixel resolution, then scaled up with visible pixels (the LED look)
  drawLeds(f: LedFeed, t: number) {
    for (const L of this.leds) {
      const s = L.small.getContext('2d')!, w = L.small.width, h = L.small.height, mode = L.o.content || 'look';
      s.fillStyle = '#000'; s.fillRect(0, 0, w, h);
      if (mode === 'look' && f.colors.length) {
        const pulse = 0.8 + 0.2 * Math.exp(-((f.beat % 1) * 6));
        for (let x = 0; x < w; x++) {
          const u = x / Math.max(1, w - 1) * (f.colors.length - 1), i = Math.floor(u), k = u - i;
          const a = f.colors[i], b = f.colors[Math.min(f.colors.length - 1, i + 1)];
          for (let y = 0; y < h; y++) {
            const wave = 0.5 + 0.5 * Math.sin(y / h * 6 - t * 2.2 + x / w * 3), v = Math.min(1, (0.6 + 0.4 * wave) * pulse);
            s.fillStyle = `rgb(${(a[0] + (b[0] - a[0]) * k) * v | 0},${(a[1] + (b[1] - a[1]) * k) * v | 0},${(a[2] + (b[2] - a[2]) * k) * v | 0})`;
            s.fillRect(x, y, 1, 1);
          }
        }
      } else if (mode === 'slides' && (f.text || f.title)) {
        s.fillStyle = '#fff'; s.textAlign = 'center'; s.textBaseline = 'middle';
        const lines = (f.text || f.title).split('\n').slice(0, 4), size = Math.min(h / (lines.length + 1.2), w / 14);
        s.font = `600 ${size}px -apple-system, sans-serif`;
        lines.forEach((ln, i) => s.fillText(ln, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.2, w * 0.92));
      } else if (mode === 'colour') { s.fillStyle = L.o.color || '#ffffff'; s.fillRect(0, 0, w, h); }
      else if (mode === 'media' && L.o.media) {
        const m = this.mediaEl(L.o.media);
        const ready = m instanceof HTMLVideoElement ? m.readyState >= 2 : m.complete && m.naturalWidth > 0;
        if (ready) {                                        // cover the wall, keeping the picture's shape
          const mw = m instanceof HTMLVideoElement ? m.videoWidth : m.naturalWidth, mh = m instanceof HTMLVideoElement ? m.videoHeight : m.naturalHeight;
          const k = Math.max(w / mw, h / mh); s.drawImage(m, (w - mw * k) / 2, (h - mh * k) / 2, mw * k, mh * k);
        }
      } else if (mode === 'off') { s.fillStyle = '#050506'; s.fillRect(0, 0, w, h); }
      const c = L.canvas.getContext('2d')!;
      c.imageSmoothingEnabled = L.screen; c.drawImage(L.small, 0, 0, L.canvas.width, L.canvas.height);
      if (!L.screen) {                          // the gaps between LED pixels
        const px = L.canvas.width / w; c.fillStyle = 'rgba(0,0,0,.3)';
        for (let x = 0; x < w; x++) c.fillRect(x * px, 0, Math.max(1, px * 0.18), L.canvas.height);
        for (let y = 0; y < h; y++) c.fillRect(0, y * px, L.canvas.width, Math.max(1, px * 0.18));
      }
      L.tex.needsUpdate = true;
    }
  }

  mediaEl(id: string) {
    let m = this.media.get(id);
    if (!m) {
      const kind = (this.mediaKinds?.[id]) || 'video';
      if (kind === 'image') { m = new Image(); m.src = `/media/${encodeURIComponent(id)}`; }
      else { const v = document.createElement('video'); v.src = `/media/${encodeURIComponent(id)}`; v.muted = true; v.loop = true; v.playsInline = true; v.play().catch(() => {}); m = v; }
      this.media.set(id, m);
    }
    return m;
  }
  mediaKinds: Record<string, string> = {};

  view(name: string, now = false) {
    const k = Math.max(this.stage.width / 12, this.stage.depth / 8), H = this.stage.deck;
    const P: Record<string, [number[], number[]]> = {
      front: [[0, H + 2, 11 * k], [0, H + 2.2, -0.6 * k]], wide: [[0, H + 1.4, 15 * k], [0, H + 2.2, -1 * k]],
      side: [[11 * k, H + 3.2, 6 * k], [0, H + 1.8, -0.5]], top: [[0, 15 * k, 4 * k], [0, H, -0.2]], stage: [[2.5, H + 1.6, -this.stage.depth / 2 + 0.6], [0, H + 3.2, 6 * k]],
      foh: [[0, 2.2, 20 * k], [0, H + 2.5, 0]],
    };
    const [p, tg] = P[name] || P.front;
    const pos = new THREE.Vector3(...p), target = new THREE.Vector3(...tg);
    if (now) { this.camera.position.copy(pos); this.controls.target.copy(target); this.camTo = null; } else this.camTo = { pos, target };
  }

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    this.reflector?.getRenderTarget().setSize(Math.min(1024, w), Math.min(1024, h));
    const a = w / h, F = 42 * DEG, wide = 1.6;       // keep the stage in the picture in a narrow panel
    this.camera.fov = a < wide ? 2 * Math.atan(Math.tan(F / 2) * wide / a) / DEG : 42;
    this.camera.aspect = a; this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.gizmo.detach(); this.gizmo.dispose();
    this.setRig([]);
    this.leds.forEach(l => l.tex.dispose());
    this.media.forEach(m => { if (m instanceof HTMLVideoElement) { m.pause(); m.removeAttribute('src'); m.load(); } });
    this.reflector?.dispose();
    this.controls.dispose(); this.composer.dispose(); this.renderer.dispose(); this.glow.dispose();
    this.scene.traverse(o => { (o as any).geometry?.dispose?.(); (o as any).material?.dispose?.(); });
  }
}
