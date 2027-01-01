// The 3D stage: the room and everything on it (from the saved Stage), and every fixture as a lamp with
// a real spotlight, a volumetric beam in haze and a glowing lens. Physically based materials with
// generated normal maps, soft shadows, a planar reflection in the deck, LED walls that show the live
// look or the lyric on air, and bloom on everything emissive. Plain Three.js: Stage3D.svelte owns one.
//
// Metres: x across (0 = centre), y up from the floor, z toward the audience (0 = middle of the deck).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { environment, scanned, type Scan } from './assets';
import { build } from './gear';
import type { Stage, StageObj } from './presets';
import { wall as wallSurface } from './textures';

export type Fix = { id: number; name: string; x: number; y: number; kind: string; model: string; pos: number[] | null; rot: number[] | null; label?: string };
export type Live = { r: number; g: number; b: number; o: number; pan: number; tilt: number; zoom: number };
/** A moving head's travel, as the DMX drives it: pan 0..1 over 540°, tilt 0..1 over 270°, 0.5 = straight down. */
export const PAN_DEG = 540, TILT_DEG = 270;
export type Quality = 'high' | 'medium' | 'low';
export type Picked = { kind: 'fixture' | 'object'; id: string | number } | null;
export type Moved = { kind: 'fixture' | 'object'; id: string | number; pos: [number, number, number]; rot: [number, number]; scale: [number, number, number] };
export type LedFeed = { colors: [number, number, number][]; beat: number; text: string; title: string };
export type Tool = 'select' | 'translate' | 'rotate' | 'scale';

const MAX_SPOTS = 32;        // shortcut: only the first 32 fixtures cast real light (beams still draw); a deferred renderer would lift this
const MAX_SHADOWS = 6;
const TUNGSTEN = new THREE.Color(1, 0.72, 0.42);       // soft shadows are costly: the first movers (then pars) cast them
const DEG = Math.PI / 180;

/** The deck's outline (in plan; shape y = -z): end stage, thrust, in the round, or a T with a catwalk and a B-stage. */
export function deckShapes(st: Stage): THREE.Shape[] {
  const W = st.width / 2, D = st.depth / 2, poly = (pts: [number, number][]) => { const s = new THREE.Shape(); pts.forEach(([x, z], i) => i ? s.lineTo(x, -z) : s.moveTo(x, -z)); s.closePath(); return s; };
  if (st.shape === 'round') { const s = new THREE.Shape(); s.absarc(0, 0, W, 0, Math.PI * 2, false); return [s]; }
  if (st.shape === 'thrust') { const t = st.width * 0.22, L = st.depth * 0.75; return [poly([[-W, -D], [W, -D], [W, D], [t, D], [t, D + L], [-t, D + L], [-t, D], [-W, D]])]; }
  if (st.shape === 'tstage') {
    const r = 2.6, cz = D + 9.5, b = new THREE.Shape(); b.absarc(0, -cz, r, 0, Math.PI * 2, false);
    return [poly([[-W, -D], [W, -D], [W, D], [1, D], [1, cz - r + 0.05], [-1, cz - r + 0.05], [-1, D], [-W, D]]), b];
  }
  return [poly([[-W, -D], [W, -D], [W, D], [-W, D]])];
}
function inside(pts: THREE.Vector2[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Where a fixture hangs when it has not been placed yet: across the top truss, by its plot position. */
export function defaultPos(f: { x: number; y: number; model?: string }, st: Stage): [number, number, number] {
  if (f.model && FLOOR_MODELS.has(f.model)) return [(f.x - 0.5) * st.width * 0.8, st.deck, f.model === 'cyc' ? -st.depth / 2 + 0.4 : st.depth / 2 - 0.6];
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

type Lamp = { f: Fix; root: THREE.Group; head: THREE.Object3D; body: THREE.Mesh[]; beams: THREE.Mesh[]; spot?: THREE.SpotLight; point?: THREE.PointLight;
  lenses: THREE.Sprite[]; panel?: THREE.Mesh; fan?: THREE.Group; power: number; warm: boolean; cur: Live;
  glow?: THREE.MeshBasicMaterial; sparks?: THREE.Points; plume?: boolean };
// How each kind of fixture throws light: cone half-angle (rad), beam brightness, real light (cd at full)
const MODEL: Record<string, { angle: number; beam: number; light: number }> = {
  par: { angle: 0.28, beam: 0.75, light: 380 }, wash: { angle: 0.17, beam: 1.0, light: 520 }, spot: { angle: 0.085, beam: 1.4, light: 600 },
  beam: { angle: 0.022, beam: 3.2, light: 160 }, bar: { angle: 0.16, beam: 0.55, light: 300 }, fresnel: { angle: 0.4, beam: 0.6, light: 420 },
  laser: { angle: 0, beam: 2.6, light: 0 }, blinder: { angle: 0, beam: 0, light: 0 }, strobe: { angle: 0, beam: 0, light: 0 }, fx: { angle: 0, beam: 0, light: 0 },
  hybrid: { angle: 0.05, beam: 1.9, light: 560 }, profile: { angle: 0.16, beam: 0.9, light: 520 }, cyc: { angle: 0.62, beam: 0.3, light: 320 },
  sunstrip: { angle: 0.45, beam: 0.22, light: 300 }, follow: { angle: 0.055, beam: 1.2, light: 900 }, co2: { angle: 0.13, beam: 1.6, light: 0 },
  tube: { angle: 0, beam: 0, light: 0 }, matrix: { angle: 0, beam: 0, light: 0 }, spark: { angle: 0, beam: 0, light: 0 },
};
/** Fixtures that stand on the floor (and point up) rather than hang from a truss. */
export const FLOOR_MODELS = new Set(['co2', 'spark', 'cyc']);
type Led = { o: StageObj; mesh: THREE.Mesh; canvas: HTMLCanvasElement; small: HTMLCanvasElement; tex: THREE.CanvasTexture; screen: boolean };

export class Rig3D {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; controls: OrbitControls;
  composer: EffectComposer; bloom: UnrealBloomPass; gizmo: TransformControls;
  stage: Stage = { preset: 'club', shape: 'end', width: 12, depth: 8, deck: 0.6, floor: 'gloss', wall: 'curtain', haze: 0.6, objects: [] };
  env = new THREE.Group(); rigGroup = new THREE.Group();
  lamps: Lamp[] = []; leds: Led[] = []; things = new Map<string, THREE.Object3D>(); hitboxes: THREE.Object3D[] = [];
  glow = glowTexture(); beamMats: THREE.ShaderMaterial[] = []; reflector: Reflector | null = null;
  raycaster = new THREE.Raycaster(); quality: Quality = 'high'; picked: Picked = null; box: THREE.BoxHelper | null = null;
  camTo: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null; ledClock = 0;
  onMove: (m: Moved[]) => void = () => {};
  selection: NonNullable<Picked>[] = []; boxes: THREE.BoxHelper[] = []; pivot = new THREE.Object3D();
  starts: { o: THREE.Object3D; m: THREE.Matrix4 }[] = []; pivotStart = new THREE.Matrix4();
  labels: CSS2DRenderer | null = null; showLabels = false; locked = new Set<string>(); gizmoMode: false | 'translate' | 'rotate' | 'scale' = false;
  house = new THREE.Group(); houseLevel = 0; grid: THREE.GridHelper | null = null; media = new Map<string, HTMLVideoElement | HTMLImageElement>();
  dragging = false;
  fly = false; keys = new Set<string>(); yaw = 0; pitch = 0;     // the free camera: WASD to move, drag to look
  shapes: THREE.Shape[] = []; outline: THREE.Vector2[][] = [];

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
    // house and work lights: scaled up to imitate bright sunlight at full (0 = dark live room)
    this.house.add(new THREE.HemisphereLight(0xfff9ee, 0x6e6050, 1));
    const key = new THREE.DirectionalLight(0xfff5dc, 1); key.position.set(10, 22, 12); this.house.add(key);
    const fill = new THREE.DirectionalLight(0xddeeff, 0.5); fill.position.set(-12, 10, 8); this.house.add(fill);
    this.scene.add(this.house); this.setHouse(0);
    this.scene.add(this.env, this.rigGroup);
    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.setTranslationSnap(0.05); this.gizmo.setRotationSnap(5 * DEG); this.gizmo.setSize(0.8);
    this.scene.add(this.gizmo.getHelper(), this.pivot);
    this.gizmo.addEventListener('objectChange', () => this.followPivot());
    this.gizmo.addEventListener('dragging-changed', e => { this.controls.enabled = !e.value; this.dragging = !!e.value; if (!e.value) this.commit(); });
    environment(this.renderer, this.scene);       // the scanned theatre: ambient light and reflections
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.65, 0.5, 0.85);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.setStage(this.stage);
    this.view('front', true);
  }

  setHouse(v: number) {
    v = Math.min(1, Math.max(0, v));
    this.houseLevel = v;
    this.house.visible = v > 0.001;
    const [hemi, key, fill] = this.house.children as [THREE.HemisphereLight, THREE.DirectionalLight, THREE.DirectionalLight];
    const sun = v * v;                                              // bright daylight at full without blowing out instruments
    hemi.intensity = 1.4 * v + 1.8 * sun;
    key.intensity = 2.2 * v + 3.2 * sun;
    fill.intensity = 0.9 * v + 1.1 * sun;
    this.renderer.toneMappingExposure = 1.05 + 0.1 * v;
    this.scene.environmentIntensity = v > 0.001 ? 0.06 + 0.85 * v : 0; // 0 = pitch black; scanned room lights up with house lights
    if (this.bloom) {
      // keep stage-light bloom in the dark, raise threshold in daylight so drums/guitar/floor don't glow
      this.bloom.threshold = 0.85 + 0.85 * v;
      this.bloom.strength = 0.65 * (1 - 0.75 * v);
    }
    this.applyHouseEnv();
  }
  private applyHouseEnv() {
    const v = this.houseLevel;
    const dark = new THREE.Color(0x020203), sky = new THREE.Color(0x7ca7d6);
    const col = dark.clone().lerp(sky, v * v * 0.72);
    this.scene.background = col;
    if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.copy(col);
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
    const on = this.onDeck(p.x, p.z);
    if (!on && !this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
    return [Math.round(p.x * 20) / 20, on ? this.stage.deck : 0, Math.round(p.z * 20) / 20];
  }
  onDeck(x: number, z: number) { return this.outline.some(pts => inside(pts, x, -z)); }
  // ---- the free camera --------------------------------------------------------------------------------
  setFly(on: boolean) {
    this.fly = on; this.controls.enabled = !on; this.camTo = null;
    if (on) { const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ'); this.yaw = e.y; this.pitch = e.x; }
    else this.controls.target.copy(this.camera.position).add(new THREE.Vector3(0, 0, -6).applyQuaternion(this.camera.quaternion));
  }
  look(dx: number, dy: number) {
    this.yaw -= dx * 0.0032; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * 0.0032));
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
  private flyStep(dt: number) {
    const k = this.keys, v = (k.has('shift') ? 14 : 4.5) * dt, f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion), r = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const m = new THREE.Vector3();
    if (k.has('w') || k.has('arrowup')) m.add(f); if (k.has('s') || k.has('arrowdown')) m.sub(f);
    if (k.has('d') || k.has('arrowright')) m.add(r); if (k.has('a') || k.has('arrowleft')) m.sub(r);
    if (k.has('e') || k.has(' ')) m.y += 1; if (k.has('q') || k.has('c')) m.y -= 1;
    if (m.lengthSq()) this.camera.position.addScaledVector(m.normalize(), v);
    this.camera.position.y = Math.max(0.3, this.camera.position.y);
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
    this.locked.clear();
    const E = this.env, W = st.width, D = st.depth, H = st.deck, high = this.quality === 'high', shadows = this.quality !== 'low';
    this.scene.fog = new THREE.FogExp2(0x020203, 0.012 + st.haze * 0.02);
    this.applyHouseEnv();
    // the venue floor (scanned concrete)
    const venue = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ ...scanned('concrete', 40), color: 0x8a8a8e, roughness: 1 }));
    venue.rotation.x = -Math.PI / 2; venue.receiveShadow = shadows; E.add(venue);
    // the deck in its shape: sides, a scanned top that is partly see-through over a mirror (a lacquered floor)
    this.shapes = deckShapes(st); this.outline = this.shapes.map(sh => sh.getPoints(64));
    const flat = (g: THREE.BufferGeometry, y: number) => { g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
    const sides = new THREE.Mesh(flat(new THREE.ExtrudeGeometry(this.shapes, { depth: Math.max(0.01, H), bevelEnabled: false, curveSegments: 48 }), 0),
      new THREE.MeshStandardMaterial({ ...scanned('blackdeck', 0.5), color: 0x1a1a1c, roughness: 0.8 }));
    sides.receiveShadow = shadows; sides.castShadow = shadows; E.add(sides);
    const SCAN: Record<string, Scan> = { wood: 'wood', concrete: 'concrete', rubber: 'rubber', black: 'blackdeck', blackdeck: 'blackdeck', gloss: 'blackdeck' };
    const scan = scanned(SCAN[st.floor] ?? 'blackdeck', st.floor === 'wood' ? 0.4 : 0.33);
    const gloss = { gloss: 0.55, black: 0.8, blackdeck: 0.8, wood: 0.86, concrete: 0.94, rubber: 0.97 }[st.floor] ?? 0.85;
    const top = new THREE.Mesh(flat(new THREE.ShapeGeometry(this.shapes, 48), H + 0.004), new THREE.MeshStandardMaterial({ ...scan,
      color: st.floor === 'gloss' ? 0x555558 : 0xffffff, roughness: st.floor === 'gloss' ? 0.35 : 1, metalness: 0.02, transparent: high, opacity: high ? gloss : 1 }));
    top.receiveShadow = shadows; E.add(top);
    if (high) {
      this.reflector = new Reflector(flat(new THREE.ShapeGeometry(this.shapes, 48), 0), { clipBias: 0.003, textureWidth: 1024, textureHeight: 1024, color: 0x8a8a8a });
      this.reflector.position.y = H + 0.001; E.add(this.reflector);
    }
    for (const pts of this.outline) {             // white edge tape around the deck, as on a real stage
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map(q => new THREE.Vector3(q.x, H + 0.008, -q.y))), new THREE.LineBasicMaterial({ color: 0xd8d8d8 }));
      E.add(line);
    }
    // the back wall
    if (st.wall === 'led') this.ledPanel({ id: '_wall', type: 'led', name: 'Back wall', x: 0, y: H, z: -D / 2 - 0.4, w: W + 4, h: 8, d: 0.2, ry: 0, content: 'look' }, E);
    else {
      const ws = st.wall === 'brick' ? scanned('brick', (W + 16) / 3, 6) : st.wall === 'plaster' ? scanned('plaster', (W + 16) / 3, 6) : wallSurface(st.wall, 4);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 16, 18), new THREE.MeshStandardMaterial({ ...ws, color: st.wall === 'brick' ? 0x8a8a8a : 0xffffff, roughness: 1 }));
      back.position.set(0, 9, -D / 2 - 0.6); back.receiveShadow = shadows; E.add(back);
    }
    for (const o of st.objects) this.addThing(o);
    this.selectMany(this.selection);              // a rebuild keeps the selection and its gizmo
  }

  addThing(o: StageObj & { hidden?: boolean; locked?: boolean }) {
    if (o.hidden) return;                              // hidden: not drawn, not pickable (the Scene list still shows it)
    if (o.locked) this.locked.add(o.id);
    const shadows = this.quality !== 'low';
    const g = new THREE.Group(); g.position.set(o.x, o.y, o.z); g.rotation.y = o.ry * DEG; g.userData = { kind: 'object', id: o.id };
    if (o.type === 'led' || o.type === 'screen') this.ledPanel(o, g, true);
    else { const m = build(o, shadows); if (m) g.add(m); }
    const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.3, o.w), Math.max(0.3, o.h), Math.max(0.3, o.d)), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = o.type === 'truss' || o.type === 'ring' ? 0 : o.h / 2; hit.userData = { kind: 'object', id: o.id }; g.add(hit); this.hitboxes.push(hit);
    this.env.add(g); this.things.set(o.id, g);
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
      const body: THREE.Mesh[] = [], mat = dark.clone(), model = MODEL[f.model] ? f.model : f.kind === 'mover' ? 'wash' : 'par', M = MODEL[model];
      const part = (g: THREE.BufferGeometry, at: [number, number, number], on: THREE.Object3D = head, keep = true) => { const m = new THREE.Mesh(g, mat); m.position.set(...at); on.add(m); if (keep) body.push(m); return m; };
      const lensAt: [number, number, number][] = [];
      let lensSize = 0.6, beamFrom = -0.2;
      let glow: THREE.MeshBasicMaterial | undefined, sparks: THREE.Points | undefined;
      const floor = FLOOR_MODELS.has(model);
      if (floor) clamp.visible = false;
      if (model === 'wash' || model === 'spot' || model === 'beam' || model === 'hybrid') {               // moving heads: base, yoke, head
        part(new THREE.BoxGeometry(0.42, 0.16, 0.32), [0, 0.1, 0], root);
        part(new THREE.BoxGeometry(0.4, 0.06, 0.12), [0, 0.03, 0]); part(new THREE.BoxGeometry(0.04, 0.34, 0.1), [-0.19, -0.12, 0]); part(new THREE.BoxGeometry(0.04, 0.34, 0.1), [0.19, -0.12, 0]);
        if (model === 'wash') { part(new THREE.CylinderGeometry(0.16, 0.13, 0.36, 28), [0, -0.24, 0]); beamFrom = -0.43; lensSize = 0.55; }
        if (model === 'spot') { part(new THREE.CylinderGeometry(0.12, 0.1, 0.52, 24), [0, -0.3, 0]); beamFrom = -0.57; lensSize = 0.4; }
        if (model === 'beam') { part(new THREE.CylinderGeometry(0.1, 0.07, 0.4, 24), [0, -0.24, 0]); beamFrom = -0.45; lensSize = 0.3; }
        if (model === 'hybrid') { part(new THREE.CylinderGeometry(0.13, 0.09, 0.46, 24), [0, -0.27, 0]); beamFrom = -0.51; lensSize = 0.35; }
        lensAt.push([0, beamFrom, 0]);
      } else if (model === 'bar') {                                                // an LED batten: 8 cells in a row
        part(new THREE.BoxGeometry(1.0, 0.08, 0.1), [0, -0.04, 0]);
        for (let c = 0; c < 8; c++) lensAt.push([-0.4375 + c * 0.125, -0.085, 0]);
        lensSize = 0.18; beamFrom = -0.09;
      } else if (model === 'blinder') {                                            // two big tungsten cells
        part(new THREE.BoxGeometry(0.56, 0.3, 0.16), [0, -0.12, 0]);
        lensAt.push([-0.13, -0.12, 0.085], [0.13, -0.12, 0.085]); lensSize = 0.7;
        if (!f.rot) head.rotation.x = 1.1;
      } else if (model === 'strobe') {
        part(new THREE.BoxGeometry(0.6, 0.18, 0.14), [0, -0.04, 0]); head.rotation.x = 0.9; lensSize = 1.1; lensAt.push([0, -0.04, 0.08]);
      } else if (model === 'fresnel') {                                            // a theatre lantern with barn doors
        part(new THREE.BoxGeometry(0.26, 0.26, 0.34), [0, -0.12, 0]);
        for (const [x, z, ry] of [[0.15, 0, 0], [-0.15, 0, 0]] as const) { const d = part(new THREE.BoxGeometry(0.01, 0.2, 0.18), [x, -0.36, z]); d.rotation.z = Math.sign(x) * 0.35 + ry; }
        if (!f.rot) head.rotation.x = f.y > 0.5 ? 0.45 : -0.45;
        beamFrom = -0.3; lensAt.push([0, beamFrom, 0]); lensSize = 0.65;
      } else if (model === 'profile' || model === 'follow') {                     // a profile spot / a followspot: a long barrel
        const L = model === 'follow' ? 0.75 : 0.5;
        part(new THREE.BoxGeometry(0.22, 0.24, 0.24), [0, -0.12, 0]);
        part(new THREE.CylinderGeometry(0.075, 0.09, L, 20), [0, -0.24 - L / 2, 0]);
        if (!f.rot) head.rotation.x = f.y > 0.5 ? 0.55 : -0.55;
        beamFrom = -0.24 - L; lensAt.push([0, beamFrom, 0]); lensSize = 0.4;
      } else if (model === 'cyc') {                                                // a cyc flood on the floor, washing up the back wall
        part(new THREE.BoxGeometry(0.42, 0.18, 0.28), [0, 0.12, 0]);
        head.rotation.x = Math.PI * 0.86; beamFrom = -0.05; lensAt.push([0, beamFrom, 0]); lensSize = 0.6;
      } else if (model === 'tube') {                                               // a pixel tube hanging down, glowing along its length
        glow = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 16), glow); tube.position.y = -0.55; head.add(tube);
        part(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12), [0, -0.03, 0]); part(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12), [0, -1.07, 0]);
      } else if (model === 'matrix') {                                             // a 5×5 matrix of tungsten-style cells
        part(new THREE.BoxGeometry(0.55, 0.55, 0.12), [0, -0.3, 0]);
        for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) lensAt.push([-0.22 + c * 0.11, -0.08 - r * 0.11, 0.065]);
        lensSize = 0.16; if (!f.rot) head.rotation.x = 1.15;
      } else if (model === 'sunstrip') {                                           // ten warm lamps in a row
        part(new THREE.BoxGeometry(1.0, 0.1, 0.12), [0, -0.05, 0]);
        for (let c = 0; c < 10; c++) lensAt.push([-0.45 + c * 0.1, -0.1, 0]);
        lensSize = 0.16; beamFrom = -0.1;
      } else if (model === 'co2') {                                                // a CO2 jet: a plume straight up
        part(new THREE.CylinderGeometry(0.09, 0.11, 0.3, 16), [0, 0.15, 0], head); part(new THREE.CylinderGeometry(0.025, 0.04, 0.12, 12), [0, 0.36, 0], head);
      } else if (model === 'spark') {                                              // a cold-spark machine: a fountain of sparks
        part(new THREE.BoxGeometry(0.32, 0.22, 0.32), [0, 0.11, 0], head);
        const n = 420, geo = new THREE.BufferGeometry(), seeds = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) seeds.set([Math.random(), (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5], i * 3);
        geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)); geo.userData.seeds = seeds;
        sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffc46a, size: 0.035, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        sparks.position.y = 0.22; sparks.frustumCulled = false; head.add(sparks);
      } else if (model === 'laser') {
        part(new THREE.BoxGeometry(0.24, 0.12, 0.3), [0, -0.06, 0]); lensAt.push([0, -0.12, 0.12]); lensSize = 0.25;
        if (!f.rot) head.rotation.x = 1.35;                                         // lasers fire out over the crowd
      } else if (model === 'fx') {
        part(new THREE.BoxGeometry(0.5, 0.25, 0.3), [0, -0.12, 0]);
      } else {                                                                     // a par can
        part(new THREE.CylinderGeometry(0.14, 0.12, 0.3, 24), [0, -0.05, 0]);
        if (!f.rot) head.rotation.x = f.y > 0.5 ? 0.3 : -0.3;
        beamFrom = -0.21; lensAt.push([0, beamFrom, 0]);
      }
      const lenses = lensAt.map(at => {
        const l = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
        l.scale.setScalar(lensSize); l.position.set(...at); head.add(l); return l;
      });
      const beams: THREE.Mesh[] = []; let spot, point, panel, fan;
      const cone = (angle: number, at: [number, number, number], into: THREE.Object3D = head) => {
        const m = new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color() }, intensity: { value: 0 }, time: { value: 0 }, haze: { value: 1 } },
          vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        this.beamMats.push(m);
        const geo = new THREE.CylinderGeometry(0.004, Math.tan(angle), 1, 40, 1, true); geo.translate(0, -0.5, 0);
        const b = new THREE.Mesh(geo, m); b.position.set(...at); b.frustumCulled = false; into.add(b); beams.push(b); return b;
      };
      if (model === 'strobe') {
        panel = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        panel.position.set(0, -0.04, 0.071); head.add(panel);
        point = new THREE.PointLight(0xffffff, 0, 18, 1.6); point.position.set(0, -0.1, 0.5); head.add(point);
      } else if (model === 'blinder') {
        point = new THREE.PointLight(0xffb060, 0, 22, 1.5); point.position.set(0, -0.12, 0.6); head.add(point);
      } else if (model === 'co2') {
        const c = cone(M.angle, [0, 0.42, 0]); c.rotation.x = Math.PI;              // the plume rises
      } else if (model === 'matrix') {
        point = new THREE.PointLight(0xffb060, 0, 20, 1.5); point.position.set(0, -0.3, 0.6); head.add(point);
      } else if (model === 'laser') {
        fan = new THREE.Group(); fan.position.set(0, -0.12, 0.15); head.add(fan);
        for (let b = 0; b < 11; b++) { const c = cone(0.0035, [0, 0, 0], fan); c.rotation.z = (b - 5) * 0.09; }
      } else if (M.angle > 0) {
        for (const at of lensAt) cone(M.angle, at);
        if (k < MAX_SPOTS) {
          spot = new THREE.SpotLight(0xffffff, 0, 45, Math.min(1.2, Math.max(0.07, M.angle * 1.15) + (model === 'bar' ? 0.3 : 0)), 0.5, 1.3);   // a beam's pool is kept a little wider, or it burns a hole
          spot.position.y = beamFrom; head.add(spot);
          const tgt = new THREE.Object3D(); tgt.position.set(0, beamFrom - 1, 0); head.add(tgt); spot.target = tgt;
          if (shadowIds.has(f.id) && this.quality !== 'low') {
            spot.castShadow = true; spot.shadow.mapSize.set(512, 512); spot.shadow.bias = -0.0004; spot.shadow.radius = 6; spot.shadow.blurSamples = 10;
            spot.shadow.camera.near = 0.3; spot.shadow.camera.far = 45;
          }
        }
      }
      const hit = new THREE.Mesh(new THREE.BoxGeometry(model === 'bar' ? 1.05 : 0.6, 0.8, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = -0.1; hit.userData = { kind: 'fixture', id: f.id }; root.add(hit); this.hitboxes.push(hit);
      const tag = document.createElement('div'); tag.className = 'lamp-label'; tag.textContent = f.label || f.name;
      const label = new CSS2DObject(tag); label.position.set(0, 0.55, 0); label.visible = this.showLabels; root.add(label);
      this.rigGroup.add(root);
      this.lamps.push({ f, root, head, body, beams, spot, point, lenses, panel, fan, glow, sparks, plume: model === 'co2', power: M.beam,
        warm: ['fresnel', 'blinder', 'matrix', 'sunstrip', 'profile'].includes(model),
        cur: old.get(f.id) || { r: 0, g: 0, b: 0, o: 0, pan: 0.5, tilt: 0.5, zoom: 0.5 } });
    });
    this.selectMany(this.selection);              // a rebuild keeps the selection and its gizmo
  }

  // ---- picking, selection and the gizmo (the Stage designer) -------------------------------------------
  root(p: Picked): THREE.Object3D | null {
    if (!p) return null;
    return p.kind === 'fixture' ? this.lamps.find(l => l.f.id === p.id)?.root ?? null : this.things.get(String(p.id)) ?? null;
  }
  select(p: Picked, gizmo: false | 'translate' | 'rotate' | 'scale' = this.gizmoMode) { this.selectMany(p ? [p] : [], gizmo); }
  /** Outline everything selected; one gizmo moves (or turns) them all together around their centre. */
  selectMany(list: Picked[], gizmo: false | 'translate' | 'rotate' | 'scale' = this.gizmoMode) {
    this.gizmoMode = gizmo;
    this.selection = list.filter((p): p is NonNullable<Picked> => !!p && !!this.root(p));
    this.picked = this.selection[0] ?? null;
    for (const b of this.boxes) { this.scene.remove(b); b.dispose(); }
    this.boxes = this.selection.map(p => {
      const r = this.root(p)!, outline = p.kind === 'fixture' ? r.children.find(c => c.userData?.kind === 'fixture') ?? r : r;   // a fixture by its body, not its beam
      const b = new THREE.BoxHelper(outline, this.locked.has(String(p.id)) ? 0x8a8a8a : 0x0a84ff); this.scene.add(b); return b;
    });
    this.gizmo.detach();
    if (!gizmo || !this.selection.length || this.selection.some(p => this.locked.has(String(p.id)))) return;
    if (this.selection.length === 1) {
      const p = this.selection[0], r = this.root(p)!;
      if (gizmo === 'scale' && p.kind === 'fixture') gizmo = 'translate';       // fixtures have their real size
      this.gizmo.attach(r); this.gizmo.setMode(gizmo);
      this.gizmo.showY = !(gizmo === 'rotate' && p.kind === 'object'); this.gizmo.showX = this.gizmo.showZ = gizmo !== 'rotate' || p.kind === 'fixture';
      return;
    }
    // several: a pivot at their centre carries them
    const c = new THREE.Vector3();
    for (const p of this.selection) c.add(this.root(p)!.getWorldPosition(new THREE.Vector3()));
    this.pivot.position.copy(c.divideScalar(this.selection.length)); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld();
    this.pivotStart.copy(this.pivot.matrixWorld).invert();
    this.starts = this.selection.map(p => { const o = this.root(p)!; o.updateMatrixWorld(); return { o, m: o.matrixWorld.clone() }; });
    this.gizmo.attach(this.pivot); this.gizmo.setMode(gizmo === 'scale' ? 'translate' : gizmo);
    this.gizmo.showX = this.gizmo.showZ = gizmo !== 'rotate'; this.gizmo.showY = true;
  }
  private followPivot() {
    if (this.gizmo.object !== this.pivot) return;
    this.pivot.updateMatrixWorld();
    const d = this.pivot.matrixWorld.clone().multiply(this.pivotStart);
    for (const { o, m } of this.starts) d.clone().multiply(m).decompose(o.position, o.quaternion, new THREE.Vector3());
  }
  commit() {
    const out: Moved[] = [];
    for (const p of this.selection) {
      const r = this.root(p); if (!r) continue;
      const e = new THREE.Euler().setFromQuaternion(r.quaternion, 'YXZ');
      out.push({ kind: p.kind, id: p.id, pos: [r.position.x, r.position.y, r.position.z].map(v => Math.round(v * 1000) / 1000) as [number, number, number],
        rot: [Math.round(e.x / DEG * 10) / 10, Math.round(e.y / DEG * 10) / 10], scale: [r.scale.x, r.scale.y, r.scale.z] });
      r.scale.set(1, 1, 1);                            // sizes are kept in w / h / d: the stage is rebuilt at the new size
    }
    if (out.length) this.onMove(out);
  }
  /** Everything whose centre is on screen inside a rectangle (canvas pixels): for box selection. */
  inRect(x0: number, y0: number, x1: number, y1: number): NonNullable<Picked>[] {
    const [ax, bx, ay, by] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)], out: NonNullable<Picked>[] = [];
    const all: NonNullable<Picked>[] = [...this.lamps.map(l => ({ kind: 'fixture' as const, id: l.f.id })), ...[...this.things.keys()].filter(k => k !== '_wall').map(id => ({ kind: 'object' as const, id }))];
    for (const p of all) { const s = this.screen(p); if (s && s.x >= ax && s.x <= bx && s.y >= ay && s.y <= by) out.push(p); }
    return out;
  }
  setLabels(on: boolean) {
    this.showLabels = on;
    if (on && !this.labels) {
      this.labels = new CSS2DRenderer(); this.labels.domElement.className = 'lamp-labels';
      this.canvas.parentElement?.appendChild(this.labels.domElement);
      const r = this.canvas.getBoundingClientRect(); this.labels.setSize(r.width, r.height);
    }
    this.rigGroup.traverse(o => { if (o instanceof CSS2DObject) o.visible = on; });
    if (this.labels) this.labels.domElement.style.display = on ? '' : 'none';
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
      c.pan += (to.pan - c.pan) * aim; c.tilt += (to.tilt - c.tilt) * aim; c.zoom += ((to.zoom ?? 0.5) - (c.zoom ?? 0.5)) * aim;
      col.setRGB(c.r, c.g, c.b);
      if (l.warm) col.multiply(TUNGSTEN);                       // halogen and tungsten lamps burn warm
      const o = Math.max(0, c.o);
      if (l.f.kind === 'mover') l.head.rotation.set(-(c.tilt - 0.5) * TILT_DEG * DEG, (c.pan - 0.5) * PAN_DEG * DEG, 0, 'YXZ');   // exactly what the DMX asks for
      for (const s of l.lenses) { s.material.color.copy(col).lerp(white, 0.35).multiplyScalar(o); s.material.opacity = Math.min(1, o * 1.4); }
      if (l.fan) l.fan.rotation.y = Math.sin(t * 1.3 + k) * 0.6;   // the laser fan sweeps
      if (l.glow) l.glow.color.copy(col).multiplyScalar(0.05 + o * 2.4);
      if (l.sparks) {                                                    // each spark flies up and falls back, again and again
        const pos = l.sparks.geometry.attributes.position as THREE.BufferAttribute, sd = l.sparks.geometry.userData.seeds as Float32Array;
        for (let i = 0; i < pos.count; i++) {
          const ph = (t * 0.9 + sd[i * 3]) % 1, h = 4.2 * ph * (1.25 - ph);
          pos.setXYZ(i, sd[i * 3 + 1] * ph * 1.6, h, sd[i * 3 + 2] * ph * 1.6);
        }
        pos.needsUpdate = true; (l.sparks.material as THREE.PointsMaterial).opacity = Math.min(1, o * 1.5);
      }
      for (const b of l.beams) {
        const m = b.material as THREE.ShaderMaterial;
        m.uniforms.color.value.copy(col); m.uniforms.intensity.value = o * l.power;
        if (l.plume) { b.scale.set(6 * (0.8 + 0.2 * Math.sin(t * 9)), 6, 6 * (0.8 + 0.2 * Math.sin(t * 9))); b.visible = o > 0.02; continue; }
        b.getWorldPosition(p); d.set(0, -1, 0).applyQuaternion(b.getWorldQuaternion(q));
        const floorY = this.onDeck(p.x, p.z) ? this.stage.deck : 0;
        const len = d.y < -0.05 ? Math.min(40, (p.y - floorY) / -d.y) : 40;
        const zw = l.f.kind === 'mover' ? 0.45 + 1.1 * (c.zoom ?? 0.5) : 1;          // zoom: 0 narrow, 1 wide
        b.scale.set(len * zw, len, len * zw); b.visible = o > 0.004;
      }
      if (l.spot) { l.spot.color.copy(col); l.spot.intensity = o * (MODEL[l.f.model]?.light ?? 380); }
      if (l.point) l.point.intensity = o * (l.warm ? 140 : 80);
      if (l.panel) (l.panel.material as THREE.MeshBasicMaterial).color.setScalar(0.08 + o * 3);
    });
    if ((this.ledClock += dt) > 1 / 30 && this.leds.length) { this.ledClock = 0; this.drawLeds(feed(), t); }
    if (this.camTo) {
      const a = 1 - Math.exp(-dt / 0.18);
      this.camera.position.lerp(this.camTo.pos, a); this.controls.target.lerp(this.camTo.target, a);
      if (this.camera.position.distanceTo(this.camTo.pos) < 0.02) this.camTo = null;
    }
    for (const b of this.boxes) b.update();
    if (this.fly) this.flyStep(dt); else this.controls.update();
    this.composer.render(dt);
    if (this.showLabels && this.labels) this.labels.render(this.scene, this.camera);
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
    this.labels?.setSize(w, h);
  }

  dispose() {
    this.gizmo.detach(); this.gizmo.dispose(); this.labels?.domElement.remove();
    this.setRig([]);
    this.leds.forEach(l => l.tex.dispose());
    this.media.forEach(m => { if (m instanceof HTMLVideoElement) { m.pause(); m.removeAttribute('src'); m.load(); } });
    this.reflector?.dispose();
    this.controls.dispose(); this.composer.dispose(); this.renderer.dispose(); this.glow.dispose();
    this.scene.traverse(o => { (o as any).geometry?.dispose?.(); (o as any).material?.dispose?.(); });
  }
}
