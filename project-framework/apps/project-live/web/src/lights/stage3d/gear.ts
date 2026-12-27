// Everything that stands on (or hangs over) the stage, as detailed models: truss, risers, scenery,
// LED-free set pieces and the band's gear (drums, amps, guitars, keys, piano, a DJ booth, mics,
// wedges, speakers). Each builder returns a group standing on y = 0, facing the audience (+z), sized
// to the object's w × h × d in metres, in its own colour when it has one.
import * as THREE from 'three';
import { blackMetal, brass, chrome, flakePaint, grilleCloth, model, plastic, scanned, tolex } from './assets';
import type { StageObj } from './presets';

type B = (o: StageObj, shadows: boolean) => THREE.Group;
const mesh = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], s: boolean, at: [number, number, number] = [0, 0, 0]) => {
  const x = new THREE.Mesh(g, m); x.position.set(...at); x.castShadow = x.receiveShadow = s; return x;
};
const tint = (o: StageObj, d: THREE.ColorRepresentation) => new THREE.Color(o.color || d);

// ---- truss ------------------------------------------------------------------------------------------
function trussSteel(color?: string | null) {
  return new THREE.MeshStandardMaterial({ ...scanned('metal', 1, 8), color: new THREE.Color(color || 0xc4c8cf), metalness: 0.95, roughness: 0.38 });
}
/** A 30 cm box truss along x: four chords, zig-zag bracing in every face, end plates. */
export function truss(len: number, color?: string | null) {
  const g = new THREE.Group(), h = 0.145, steel = trussSteel(color);
  for (const [y, z] of [[h, h], [h, -h], [-h, h], [-h, -h]]) { const c = mesh(new THREE.CylinderGeometry(0.024, 0.024, len, 10), steel, false); c.rotation.z = Math.PI / 2; c.position.set(0, y, z); g.add(c); }
  const brace = new THREE.CylinderGeometry(0.009, 0.009, 1, 6), step = 0.29;
  const strut = (a: THREE.Vector3, b: THREE.Vector3) => {
    const m = new THREE.Mesh(brace, steel), d = b.clone().sub(a);
    m.scale.y = d.length(); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(m);
  };
  for (let x = -len / 2, k = 0; x < len / 2 - step / 2; x += step, k++) {
    const x2 = Math.min(len / 2, x + step), z = k % 2 ? 1 : -1;
    strut(new THREE.Vector3(x, h, -h * z), new THREE.Vector3(x2, h, h * z));        // top
    strut(new THREE.Vector3(x, -h, -h * z), new THREE.Vector3(x2, -h, h * z));      // bottom
    strut(new THREE.Vector3(x, -h * z, h), new THREE.Vector3(x2, h * z, h));        // front
    strut(new THREE.Vector3(x, -h * z, -h), new THREE.Vector3(x2, h * z, -h));      // back
  }
  for (const x of [-len / 2, len / 2]) g.add(mesh(new THREE.BoxGeometry(0.012, 0.34, 0.34), steel, false, [x, 0, 0]));
  return g;
}
export function ring(r: number, color?: string | null) {
  const g = new THREE.Group(), steel = trussSteel(color);
  for (const [y, dr] of [[0.145, 0.145], [0.145, -0.145], [-0.145, 0.145], [-0.145, -0.145]]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(r + dr, 0.024, 8, 128), steel); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t);
  }
  const n = Math.round(r * 2 * Math.PI / 0.29), brace = new THREE.CylinderGeometry(0.009, 0.009, 1, 6);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    for (const dr of [0.145, -0.145]) {
      const m = new THREE.Mesh(brace, steel); m.scale.y = 0.41;
      m.position.set(Math.cos(a) * (r + dr), 0, Math.sin(a) * (r + dr)); m.rotation.set(0, -a, i % 2 ? 0.78 : -0.78, 'YXZ'); g.add(m);
    }
  }
  return g;
}

// ---- set pieces ------------------------------------------------------------------------------------------
const B: Record<string, B> = {
  truss: o => truss(o.w, o.color),
  ring: o => ring(o.w / 2, o.color),
  tower: (o, s) => {
    const g = new THREE.Group(), t = truss(o.h, o.color); t.rotation.z = Math.PI / 2; t.position.y = o.h / 2; g.add(t);
    g.add(mesh(new THREE.BoxGeometry(0.9, 0.03, 0.9), blackMetal(), s, [0, 0.015, 0]));
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.012, 0.42), trussSteel(o.color), false, [0, o.h, 0]));
    return g;
  },
  riser: (o, s) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(o.w, o.h - 0.02, o.d), new THREE.MeshStandardMaterial({ ...scanned('blackdeck', o.w / 2, o.h), color: tint(o, 0x3a3a3e), roughness: 0.9 }), s, [0, (o.h - 0.02) / 2, 0]));
    g.add(mesh(new THREE.BoxGeometry(o.w, 0.02, o.d), new THREE.MeshStandardMaterial({ ...scanned('rubber', o.w, o.d), color: 0x2a2a2c, roughness: 0.85 }), s, [0, o.h - 0.01, 0]));   // non-slip top
    return g;
  },
  steps: (o, s) => {
    const g = new THREE.Group(), n = Math.max(2, Math.round(o.h / 0.18)), mat = new THREE.MeshStandardMaterial({ ...scanned('blackdeck', 1), color: tint(o, 0x3a3a3e), roughness: 0.85 });
    for (let i = 0; i < n; i++) { const h = o.h * (i + 1) / n; g.add(mesh(new THREE.BoxGeometry(o.w, h, o.d / n), mat, s, [0, h / 2, o.d / 2 - o.d / n * (i + 0.5)])); }
    return g;
  },
  column: (o, s) => {
    const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ ...scanned('plaster', 1, o.h / 2), color: tint(o, 0xd8d2c8), roughness: 0.9 });
    g.add(mesh(new THREE.CylinderGeometry(o.w / 2, o.w / 2, o.h - 0.3, 40), m, s, [0, o.h / 2, 0]));
    g.add(mesh(new THREE.BoxGeometry(o.w * 1.25, 0.15, o.w * 1.25), m, s, [0, 0.075, 0]), mesh(new THREE.BoxGeometry(o.w * 1.25, 0.15, o.w * 1.25), m, s, [0, o.h - 0.075, 0]));
    return g;
  },
  flat: (o, s) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(o.w, o.h, o.d), new THREE.MeshStandardMaterial({ ...scanned('plaster', o.w / 2, o.h / 2), color: tint(o, 0x2a2a30), roughness: 0.92 }), s, [0, o.h / 2, 0]));
    for (const x of [-o.w / 2 + 0.4, o.w / 2 - 0.4]) { const brace = mesh(new THREE.BoxGeometry(0.05, o.h * 0.8, 0.05), blackMetal(), s, [x, o.h * 0.38, -0.45]); brace.rotation.x = -0.45; g.add(brace); }
    return g;
  },
  speaker: (o, s) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(o.w, o.h, o.d), tolex(Math.max(1, o.h)), s, [0, o.h / 2, 0]));
    g.add(mesh(new THREE.PlaneGeometry(o.w * 0.9, o.h * 0.94), grilleCloth(), false, [0, o.h / 2, o.d / 2 + 0.002]));
    for (const y of [0.02, o.h - 0.02]) for (const x of [-o.w / 2, o.w / 2]) g.add(mesh(new THREE.SphereGeometry(0.025, 10, 8), chrome(), false, [x, y, o.d / 2]));   // corner protectors
    return g;
  },
  wedge: (o, s) => {
    const g = new THREE.Group(), shape = new THREE.Shape();
    shape.moveTo(-o.d / 2, 0); shape.lineTo(o.d / 2, 0); shape.lineTo(o.d / 2 - 0.08, o.h * 0.45); shape.lineTo(-o.d / 2, o.h); shape.closePath();
    const body = mesh(new THREE.ExtrudeGeometry(shape, { depth: o.w, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012 }), tolex(), s);
    body.rotation.y = -Math.PI / 2; body.position.x = o.w / 2; g.add(body);
    const face = mesh(new THREE.PlaneGeometry(o.w * 0.9, Math.hypot(o.d - 0.08, o.h * 0.55) * 0.9), grilleCloth(), false);
    face.position.set(0, o.h * 0.72, 0.02); face.rotation.x = -Math.atan2(o.d - 0.08, o.h * 0.55); g.add(face);
    return g;
  },
  amp: (o, s) => {                             // a head on a 4×12 cabinet
    const g = new THREE.Group(), cab = o.h * 0.72, head = o.h - cab - 0.02;
    g.add(mesh(new THREE.BoxGeometry(o.w, cab, o.d), tolex(), s, [0, cab / 2, 0]));
    g.add(mesh(new THREE.PlaneGeometry(o.w * 0.88, cab * 0.88), new THREE.MeshStandardMaterial({ ...scanned('rubber', 3), color: tint(o, 0x3a3226), roughness: 1 }), false, [0, cab / 2, o.d / 2 + 0.002]));
    g.add(mesh(new THREE.BoxGeometry(o.w, head, o.d * 0.8), tolex(), s, [0, cab + 0.02 + head / 2, -o.d * 0.08]));
    const panel = mesh(new THREE.PlaneGeometry(o.w * 0.9, head * 0.45), brass(), false, [0, cab + 0.02 + head * 0.55, o.d * 0.32 + 0.002]); g.add(panel);
    for (let i = 0; i < 8; i++) { const k = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 14), plastic(0x0c0c0c), false, [-o.w * 0.38 + i * o.w * 0.1, cab + 0.02 + head * 0.55, o.d * 0.32 + 0.012]); k.rotation.x = Math.PI / 2; g.add(k); }
    g.add(mesh(new THREE.SphereGeometry(0.008, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a }), false, [o.w * 0.42, cab + 0.02 + head * 0.55, o.d * 0.32 + 0.01]));   // power lamp
    return g;
  },
  bassamp: (o, s) => {                         // tall 8x10 bass cabinet with brushed-silver head
    const g = new THREE.Group(), cab = o.h * 0.78, head = o.h - cab - 0.025;
    g.add(mesh(new THREE.BoxGeometry(o.w, cab, o.d), tolex(1.4), s, [0, cab / 2, 0]));
    g.add(mesh(new THREE.PlaneGeometry(o.w * 0.88, cab * 0.9), grilleCloth(), false, [0, cab / 2, o.d / 2 + 0.002]));
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.75 });
    for (let row = 0; row < 4; row++) for (const sx of [-1, 1]) {
      const spk = mesh(new THREE.CircleGeometry(o.w * 0.16, 20), coneMat, false, [sx * o.w * 0.21, cab * (0.16 + row * 0.225), o.d / 2 + 0.003]);
      g.add(spk);
    }
    for (const sx of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.24, 0.04), chrome(), false, [sx * (o.w / 2 + 0.015), cab * 0.62, 0]));
    g.add(mesh(new THREE.BoxGeometry(o.w * 0.96, head, o.d * 0.78), tolex(), s, [0, cab + 0.025 + head / 2, -o.d * 0.06]));
    g.add(mesh(new THREE.PlaneGeometry(o.w * 0.88, head * 0.48), chrome(), false, [0, cab + 0.025 + head * 0.52, o.d * 0.33 + 0.002]));
    for (let i = 0; i < 9; i++) {
      const k = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 12), plastic(0x111114), false, [-o.w * 0.36 + i * o.w * 0.088, cab + 0.025 + head * 0.52, o.d * 0.33 + 0.012]);
      k.rotation.x = Math.PI / 2; g.add(k);
    }
    g.add(mesh(new THREE.SphereGeometry(0.009, 8, 8), new THREE.MeshBasicMaterial({ color: 0x0a84ff, toneMapped: false }), false, [o.w * 0.4, cab + 0.025 + head * 0.52, o.d * 0.33 + 0.012]));
    return g;
  },
  acoustic: (o, s) => {                        // dreadnought acoustic guitar on a stand
    const g = new THREE.Group(), k = o.h / 1.08, body = new THREE.Shape();
    body.moveTo(0, 0); body.bezierCurveTo(0.22, 0, 0.23, 0.2, 0.145, 0.28); body.bezierCurveTo(0.115, 0.32, 0.155, 0.38, 0.165, 0.44);
    body.bezierCurveTo(0.17, 0.52, 0.06, 0.535, 0.032, 0.52); body.lineTo(-0.032, 0.52); body.bezierCurveTo(-0.06, 0.535, -0.17, 0.52, -0.165, 0.44);
    body.bezierCurveTo(-0.155, 0.38, -0.115, 0.32, -0.145, 0.28); body.bezierCurveTo(-0.23, 0.2, -0.22, 0, 0, 0);
    const spruce = new THREE.MeshStandardMaterial({ ...scanned('wood', 0.4, 0.6), color: tint(o, 0xc88e52), roughness: 0.42 });
    const sideWood = new THREE.MeshStandardMaterial({ ...scanned('wood', 0.4), color: new THREE.Color(0x5c341d), roughness: 0.48 });
    const rose = new THREE.MeshStandardMaterial({ color: 0x2c1b14, roughness: 0.55 });
    const gtr = new THREE.Group();
    const b = mesh(new THREE.ExtrudeGeometry(body, { depth: 0.105, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }), [spruce, sideWood], s);
    b.position.z = -0.052; gtr.add(b);
    // sound hole + cream rosette + tortoise pickguard + bridge
    gtr.add(mesh(new THREE.CircleGeometry(0.052, 28), new THREE.MeshStandardMaterial({ color: 0x0c0907, roughness: 1 }), false, [0, 0.35, 0.06]));
    gtr.add(mesh(new THREE.RingGeometry(0.052, 0.06, 32), new THREE.MeshStandardMaterial({ color: 0xead8b8, roughness: 0.4 }), false, [0, 0.35, 0.061]));
    const pg = mesh(new THREE.CircleGeometry(0.068, 24, -Math.PI * 0.65, Math.PI * 0.9), new THREE.MeshStandardMaterial({ color: 0x3b170e, roughness: 0.35 }), false, [0.055, 0.3, 0.06]);
    gtr.add(pg);
    gtr.add(mesh(new THREE.BoxGeometry(0.14, 0.028, 0.012), rose, false, [0, 0.16, 0.062]));
    gtr.add(mesh(new THREE.BoxGeometry(0.072, 0.005, 0.014), plastic(0xf4f0e8), false, [0, 0.164, 0.065]));
    // neck, fretboard, frets, headstock, 6 tuners & strings
    gtr.add(mesh(new THREE.BoxGeometry(0.048, 0.44, 0.026), sideWood, s, [0, 0.72, 0.025]));
    gtr.add(mesh(new THREE.BoxGeometry(0.05, 0.46, 0.008), rose, false, [0, 0.71, 0.041]));
    gtr.add(mesh(new THREE.BoxGeometry(0.078, 0.155, 0.018), sideWood, s, [0, 0.99, 0.018]));
    gtr.children.at(-1)!.rotation.x = -0.22;
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const peg = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.018, 10), chrome(), false, [sx * 0.046, 0.945 + i * 0.042, 0.016 - i * 0.007]);
      peg.rotation.z = Math.PI / 2; gtr.add(peg);
    }
    for (let i = 0; i < 6; i++) gtr.add(mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 0.78, 4), brass(), false, [-0.014 + i * 0.0056, 0.55, 0.062]));
    gtr.scale.setScalar(k); gtr.position.set(0, 0.08 * k, 0); gtr.rotation.x = -0.14; g.add(gtr);
    const leg = (a: number) => { const m = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 6), blackMetal(), s, [Math.sin(a) * 0.13, 0.05, Math.cos(a) * 0.13 - 0.06]); m.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2); return m; };
    g.add(leg(0), leg(2.1), leg(-2.1), mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.62 * k, 6), blackMetal(), s, [0, 0.41 * k, -0.1]));
    return g;
  },
  electric: (o, s) => {                        // double-cutaway S-style electric guitar
    const g = new THREE.Group(), k = o.h / 1.06, body = new THREE.Shape();
    body.moveTo(0, 0); body.bezierCurveTo(0.2, 0, 0.21, 0.16, 0.15, 0.22); body.bezierCurveTo(0.12, 0.26, 0.15, 0.33, 0.17, 0.38);
    body.bezierCurveTo(0.18, 0.46, 0.08, 0.47, 0.05, 0.42); body.lineTo(-0.05, 0.42); body.bezierCurveTo(-0.08, 0.47, -0.18, 0.46, -0.17, 0.38);
    body.bezierCurveTo(-0.15, 0.33, -0.12, 0.26, -0.15, 0.22); body.bezierCurveTo(-0.21, 0.16, -0.2, 0, 0, 0);
    const paint = flakePaint(tint(o, 0xb21828), 0.32), maple = new THREE.MeshStandardMaterial({ ...scanned('wood', 0.3), color: 0xe6c89e, roughness: 0.45 });
    const gtr = new THREE.Group();
    const b = mesh(new THREE.ExtrudeGeometry(body, { depth: 0.044, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.009, bevelSegments: 3 }), paint, s); b.position.z = -0.022; gtr.add(b);
    // 3-ply pickguard, 3 single-coil pickups, knobs, tremolo bridge
    gtr.add(mesh(new THREE.BoxGeometry(0.135, 0.24, 0.008), plastic(0xf4f0e4), false, [0.012, 0.23, 0.03]));
    for (let i = 0; i < 3; i++) gtr.add(mesh(new THREE.BoxGeometry(0.072, 0.018, 0.012), plastic(0xffffff), false, [0, 0.185 + i * 0.068, 0.036]));
    for (let i = 0; i < 3; i++) { const kn = mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.014, 12), plastic(0xeeeadd), false, [0.095 - i * 0.008, 0.11 + i * 0.038, 0.036]); kn.rotation.x = Math.PI / 2; gtr.add(kn); }
    gtr.add(mesh(new THREE.BoxGeometry(0.078, 0.034, 0.016), chrome(), false, [0, 0.105, 0.032]));
    gtr.add(mesh(new THREE.BoxGeometry(0.046, 0.48, 0.024), maple, s, [0, 0.65, 0.01]), mesh(new THREE.BoxGeometry(0.066, 0.17, 0.018), maple, s, [0.008, 0.96, 0.008]));
    for (let i = 0; i < 6; i++) { const peg = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.018, 8), chrome(), false, [-0.032, 0.9 + i * 0.024, 0.01]); peg.rotation.z = Math.PI / 2; gtr.add(peg); }
    for (let i = 0; i < 6; i++) gtr.add(mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 0.82, 4), chrome(), false, [-0.0125 + i * 0.005, 0.51, 0.036]));
    gtr.scale.setScalar(k); gtr.position.set(0, 0.08 * k, 0); gtr.rotation.x = -0.12; g.add(gtr);
    const leg = (a: number) => { const m = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.35, 6), blackMetal(), s, [Math.sin(a) * 0.12, 0.05, Math.cos(a) * 0.12 - 0.05]); m.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2); return m; };
    g.add(leg(0), leg(2.1), leg(-2.1), mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.62 * k, 6), blackMetal(), s, [0, 0.41 * k, -0.08]));
    return g;
  },
  lespaul: (o, s) => {                         // single-cutaway LP-style electric guitar with dual humbuckers
    const g = new THREE.Group(), k = o.h / 1.05, body = new THREE.Shape();
    body.moveTo(0, 0); body.bezierCurveTo(0.205, 0, 0.215, 0.16, 0.14, 0.23); body.bezierCurveTo(0.11, 0.26, 0.155, 0.33, 0.155, 0.4);
    body.bezierCurveTo(0.15, 0.47, 0.075, 0.46, 0.05, 0.41); body.lineTo(-0.045, 0.42); body.bezierCurveTo(-0.11, 0.46, -0.16, 0.41, -0.15, 0.32);
    body.bezierCurveTo(-0.14, 0.26, -0.16, 0.22, -0.19, 0.18); body.bezierCurveTo(-0.22, 0.1, -0.2, 0, 0, 0);
    const paint = flakePaint(tint(o, 0xb86a1c), 0.28), mahog = new THREE.MeshStandardMaterial({ color: 0x3b1e12, roughness: 0.45 });
    const gtr = new THREE.Group();
    const b = mesh(new THREE.ExtrudeGeometry(body, { depth: 0.054, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 3 }), paint, s); b.position.z = -0.027; gtr.add(b);
    for (const y of [0.18, 0.285]) {
      gtr.add(mesh(new THREE.BoxGeometry(0.09, 0.046, 0.008), plastic(0xefe4cc), false, [0, y, 0.036]));
      gtr.add(mesh(new THREE.BoxGeometry(0.074, 0.034, 0.014), chrome(), false, [0, y, 0.04]));
    }
    for (const [x, y] of [[0.085, 0.14], [0.125, 0.11], [0.095, 0.075], [0.135, 0.06]]) {
      const kn = mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.016, 14), brass(), false, [x, y, 0.04]); kn.rotation.x = Math.PI / 2; gtr.add(kn);
    }
    gtr.add(mesh(new THREE.BoxGeometry(0.08, 0.024, 0.016), chrome(), false, [0, 0.115, 0.039]));
    gtr.add(mesh(new THREE.BoxGeometry(0.048, 0.45, 0.026), mahog, s, [0, 0.63, 0.01]), mesh(new THREE.BoxGeometry(0.076, 0.155, 0.02), plastic(0x0c0c0f), s, [0, 0.93, 0.005]));
    gtr.children.at(-1)!.rotation.x = -0.2;
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const peg = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.018, 8), chrome(), false, [sx * 0.045, 0.885 + i * 0.04, 0.005 - i * 0.006]); peg.rotation.z = Math.PI / 2; gtr.add(peg);
    }
    for (let i = 0; i < 6; i++) gtr.add(mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.78, 4), chrome(), false, [-0.0125 + i * 0.005, 0.5, 0.045]));
    gtr.scale.setScalar(k); gtr.position.set(0, 0.08 * k, 0); gtr.rotation.x = -0.12; g.add(gtr);
    const leg = (a: number) => { const m = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.35, 6), blackMetal(), s, [Math.sin(a) * 0.12, 0.05, Math.cos(a) * 0.12 - 0.05]); m.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2); return m; };
    g.add(leg(0), leg(2.1), leg(-2.1), mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.62 * k, 6), blackMetal(), s, [0, 0.41 * k, -0.08]));
    return g;
  },
  bass: (o, s) => {                            // 4-string P/J bass guitar (longer scale & heavier hardware)
    const g = new THREE.Group(), k = o.h / 1.22, body = new THREE.Shape();
    body.moveTo(0, 0); body.bezierCurveTo(0.22, 0, 0.225, 0.18, 0.155, 0.25); body.bezierCurveTo(0.125, 0.29, 0.16, 0.37, 0.18, 0.43);
    body.bezierCurveTo(0.185, 0.51, 0.075, 0.52, 0.045, 0.46); body.lineTo(-0.045, 0.46); body.bezierCurveTo(-0.08, 0.52, -0.19, 0.5, -0.175, 0.41);
    body.bezierCurveTo(-0.15, 0.35, -0.125, 0.28, -0.16, 0.23); body.bezierCurveTo(-0.225, 0.16, -0.22, 0, 0, 0);
    const paint = flakePaint(tint(o, 0x16396e), 0.3), rose = new THREE.MeshStandardMaterial({ color: 0x2b1b14, roughness: 0.55 });
    const gtr = new THREE.Group();
    const b = mesh(new THREE.ExtrudeGeometry(body, { depth: 0.048, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.009, bevelSegments: 3 }), paint, s); b.position.z = -0.024; gtr.add(b);
    gtr.add(mesh(new THREE.BoxGeometry(0.145, 0.26, 0.008), plastic(0x141418), false, [0.015, 0.23, 0.032]));
    gtr.add(mesh(new THREE.BoxGeometry(0.08, 0.024, 0.014), plastic(0x0a0a0c), false, [0, 0.25, 0.038]));
    gtr.add(mesh(new THREE.BoxGeometry(0.085, 0.02, 0.014), plastic(0x0a0a0c), false, [0, 0.16, 0.038]));
    gtr.add(mesh(new THREE.BoxGeometry(0.04, 0.12, 0.008), chrome(), false, [0.105, 0.125, 0.035]));
    for (let i = 0; i < 3; i++) { const kn = mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.015, 12), chrome(), false, [0.105, 0.09 + i * 0.035, 0.041]); kn.rotation.x = Math.PI / 2; gtr.add(kn); }
    gtr.add(mesh(new THREE.BoxGeometry(0.086, 0.036, 0.018), chrome(), false, [0, 0.085, 0.035]));
    gtr.add(mesh(new THREE.BoxGeometry(0.046, 0.62, 0.026), rose, s, [0, 0.76, 0.01]), mesh(new THREE.BoxGeometry(0.082, 0.19, 0.02), new THREE.MeshStandardMaterial({ ...scanned('wood', 0.3), color: 0xe2c396, roughness: 0.45 }), s, [0.01, 1.12, 0.008]));
    for (let i = 0; i < 4; i++) { const peg = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10), chrome(), false, [-0.042, 1.055 + i * 0.042, 0.01]); peg.rotation.z = Math.PI / 2; gtr.add(peg); }
    for (let i = 0; i < 4; i++) gtr.add(mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.99, 6), chrome(), false, [-0.013 + i * 0.0087, 0.58, 0.04]));
    gtr.scale.setScalar(k); gtr.position.set(0, 0.08 * k, 0); gtr.rotation.x = -0.12; g.add(gtr);
    const leg = (a: number) => { const m = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.36, 6), blackMetal(), s, [Math.sin(a) * 0.13, 0.05, Math.cos(a) * 0.13 - 0.05]); m.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2); return m; };
    g.add(leg(0), leg(2.1), leg(-2.1), mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.72 * k, 6), blackMetal(), s, [0, 0.46 * k, -0.09]));
    return g;
  },
  guitar: (o, s) => B.electric(o, s),           // legacy "guitar" renders as our upgraded S-style electric
  synth: (o, s) => {                           // dual-tier stage synth rig on a Z-stand
    const g = new THREE.Group(), m = blackMetal(), low = o.h * 0.64, high = o.h * 0.9;
    for (const sx of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.036, low, 0.036), m, s, [sx * o.w * 0.36, low / 2, -0.05]));
      g.add(mesh(new THREE.BoxGeometry(0.04, 0.036, o.d * 0.85), m, s, [sx * o.w * 0.36, 0.018, 0]));
      const riser = mesh(new THREE.BoxGeometry(0.03, high - low + 0.08, 0.03), m, s, [sx * o.w * 0.36, (low + high) / 2, -0.16]); riser.rotation.x = 0.25; g.add(riser);
    }
    const board = (w: number, y: number, z: number, tilt: number, col: THREE.ColorRepresentation) => {
      const k = new THREE.Group(); k.position.set(0, y, z); k.rotation.x = tilt;
      k.add(mesh(new THREE.BoxGeometry(w, 0.09, 0.34), plastic(col), s, [0, 0.045, 0]));
      k.add(mesh(new THREE.BoxGeometry(w * 0.86, 0.014, 0.14), new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.3 }), false, [0, 0.095, 0.08]));
      const n = Math.round(w * 28);
      for (let i = 0; i < n; i++) if ([1, 3, 6, 8, 10].includes(i % 12)) k.add(mesh(new THREE.BoxGeometry(w * 0.86 / n * 0.62, 0.018, 0.085), plastic(0x080808), false, [-w * 0.43 + (i + 0.5) * w * 0.86 / n, 0.108, 0.055]));
      for (let i = 0; i < 8; i++) k.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.014, 10), chrome(), false, [-w * 0.35 + i * 0.06, 0.1, -0.09]));
      k.add(mesh(new THREE.BoxGeometry(0.07, 0.008, 0.03), new THREE.MeshBasicMaterial({ color: 0x0a84ff, toneMapped: false }), false, [w * 0.28, 0.095, -0.09]));
      g.add(k);
    };
    board(o.w, low, 0.04, 0, tint(o, 0x16161a));
    board(o.w * 0.78, high, -0.14, 0.32, 0x6b1414);
    return g;
  },
  mic: (o, s) => {                             // a boom mic stand
    const g = new THREE.Group(), m = blackMetal();
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.02, 30), m, s, [0, 0.01, 0]), mesh(new THREE.CylinderGeometry(0.011, 0.011, o.h * 0.85, 8), m, s, [0, o.h * 0.425, 0]));
    const boom = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 8), m, s, [0, o.h * 0.85, 0.2]); boom.rotation.x = 1.15; g.add(boom);
    const mic = mesh(new THREE.CylinderGeometry(0.02, 0.013, 0.17, 16), m, s, [0, o.h * 0.94, 0.45]); mic.rotation.x = 1.15; g.add(mic);
    g.add(mesh(new THREE.SphereGeometry(0.026, 16, 12), new THREE.MeshStandardMaterial({ color: 0x9a9aa0, metalness: 0.9, roughness: 0.55, wireframe: false }), s, [0, o.h * 0.975, 0.525]));
    return g;
  },
  keys: (o, s) => {                            // a stage keyboard on an X stand
    const g = new THREE.Group(), m = blackMetal(), top = o.h * 0.88;
    for (const sx of [-1, 1]) for (const r of [0.55, -0.55]) { const l = mesh(new THREE.BoxGeometry(0.03, top * 1.15, 0.03), m, s, [sx * o.w * 0.3, top / 2, 0]); l.rotation.x = r; g.add(l); }
    g.add(mesh(new THREE.BoxGeometry(o.w, 0.1, 0.36), plastic(tint(o, 0x2a0d0d)), s, [0, top + 0.05, 0]));
    g.add(mesh(new THREE.BoxGeometry(o.w * 0.86, 0.014, 0.15), new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.3 }), false, [0, top + 0.105, 0.08]));
    for (let i = 0; i < 36; i++) if ([1, 3, 6, 8, 10].includes(i % 12)) g.add(mesh(new THREE.BoxGeometry(o.w * 0.86 / 52 * 0.6, 0.018, 0.09), plastic(0x080808), false, [-o.w * 0.43 + (i + 0.5) * o.w * 0.86 / 36, top + 0.118, 0.055]));
    for (let i = 0; i < 10; i++) { const k = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.015, 12), chrome(), false, [-o.w * 0.4 + i * 0.05, top + 0.11, -0.1]); g.add(k); }
    return g;
  },
  piano: (o, s) => {                           // a grand piano, lid propped open
    const g = new THREE.Group(), black = flakePaint(tint(o, 0x060607), 0.1), sh = new THREE.Shape(), w = o.w, d = o.d;
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, d * 0.35); sh.bezierCurveTo(w / 2, d * 0.7, w * 0.05, d * 0.6, 0, d); sh.bezierCurveTo(-w * 0.35, d * 1.02, -w / 2, d * 0.8, -w / 2, d * 0.6); sh.closePath();
    const body = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.32, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01 }), black, s);
    body.rotation.x = Math.PI / 2; body.position.set(0, o.h * 0.72 + 0.32, d / 2); g.add(body);
    const lid = mesh(new THREE.ShapeGeometry(sh), black, s); lid.rotation.set(Math.PI / 2, 0, 0); lid.position.set(0, o.h * 0.72 + 0.33, d / 2);
    const hinge = new THREE.Group(); hinge.position.set(w / 2, o.h * 0.72 + 0.33, 0); lid.position.set(-w / 2, 0, d / 2); hinge.add(lid); hinge.rotation.z = 0.7; g.add(hinge);
    for (const [x, z] of [[-w / 2 + 0.1, d / 2 - 0.1], [w / 2 - 0.1, d / 2 - 0.1], [0, -d / 2 + 0.25]]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.04, o.h * 0.72, 16), black, s, [x, o.h * 0.36, -z]));
    g.add(mesh(new THREE.BoxGeometry(w * 0.92, 0.02, 0.16), new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.3 }), false, [0, o.h * 0.72 + 0.05, d / 2 + 0.08]));
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.05, 0.35), black, s, [0, 0.48, d / 2 + 0.55]));
    g.rotation.y = Math.PI;                    // keys toward the back: the pianist faces the audience side-on
    return g;
  },
  dj: (o, s) => {                              // a DJ booth: two decks and a mixer, a laptop
    const g = new THREE.Group(), top = o.h;
    g.add(mesh(new THREE.BoxGeometry(o.w, top - 0.04, o.d), new THREE.MeshStandardMaterial({ color: tint(o, 0x0c0c0e), roughness: 0.4, metalness: 0.3 }), s, [0, (top - 0.04) / 2, 0]));
    g.add(mesh(new THREE.BoxGeometry(o.w + 0.04, 0.04, o.d + 0.04), flakePaint(0x101012, 0.7), s, [0, top - 0.02, 0]));
    const deck = (x: number) => {
      const d = new THREE.Group(); d.position.set(x, top, -0.05);
      d.add(mesh(new THREE.BoxGeometry(0.32, 0.1, 0.42), plastic(0x1a1a1d), s, [0, 0.05, 0]));
      const plat = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 48), new THREE.MeshStandardMaterial({ color: 0x2a2a2e, metalness: 0.8, roughness: 0.3 }), false, [0, 0.11, 0.04]); d.add(plat);
      d.add(mesh(new THREE.PlaneGeometry(0.16, 0.08), new THREE.MeshBasicMaterial({ color: 0x1e64ff, toneMapped: false }), false, [0, 0.1015, -0.14]));
      d.children.at(-1)!.rotation.x = -Math.PI / 2;
      return d;
    };
    g.add(deck(-0.36), deck(0.36));
    const mixer = new THREE.Group(); mixer.position.set(0, top, -0.05);
    mixer.add(mesh(new THREE.BoxGeometry(0.3, 0.09, 0.4), plastic(0x141416), s, [0, 0.045, 0]));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) mixer.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.015, 12), plastic(j === 3 ? 0xff3b30 : 0x2a2a2a), false, [-0.1 + i * 0.065, 0.098, -0.14 + j * 0.05]));
    for (let i = 0; i < 4; i++) mixer.add(mesh(new THREE.BoxGeometry(0.012, 0.012, 0.025), new THREE.MeshBasicMaterial({ color: 0x30d158, toneMapped: false }), false, [-0.1 + i * 0.065, 0.096, 0.12]));
    g.add(mixer);
    const lap = new THREE.Group(); lap.position.set(0.75, top, 0.05);
    lap.add(mesh(new THREE.BoxGeometry(0.33, 0.015, 0.23), new THREE.MeshStandardMaterial({ color: 0xa8a9ad, metalness: 0.9, roughness: 0.35 }), s, [0, 0.008, 0]));
    const scr = mesh(new THREE.PlaneGeometry(0.31, 0.2), new THREE.MeshBasicMaterial({ color: 0x223355, toneMapped: false }), false, [0, 0.11, -0.12]); scr.rotation.x = -0.25; lap.add(scr);
    g.add(lap);
    g.add(mesh(new THREE.PlaneGeometry(o.w * 0.94, (top - 0.1) * 0.8), new THREE.MeshStandardMaterial({ ...scanned('metal', 4, 1), color: 0x1a1a1e, metalness: 0.9, roughness: 0.35 }), false, [0, top * 0.48, o.d / 2 + 0.002]));
    return g;
  },
  drums: (o, s) => {                           // a five-piece kit: flake shells, chrome hardware, brass cymbals, a scanned throne
    const g = new THREE.Group(), shell = flakePaint(tint(o, 0x5a0f14)), head = new THREE.MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.6 }), steel = chrome(), cym = brass();
    const drum = (r: number, h: number, at: [number, number, number], rot: [number, number, number] = [0, 0, 0]) => {
      const d = new THREE.Group(); d.position.set(...at); d.rotation.set(...rot);
      d.add(mesh(new THREE.CylinderGeometry(r, r, h, 40, 1, true), shell, s));
      for (const y of [h / 2, -h / 2]) { const hd = mesh(new THREE.CircleGeometry(r, 40), head, false, [0, y, 0]); hd.rotation.x = y > 0 ? -Math.PI / 2 : Math.PI / 2; d.add(hd);
        d.add(mesh(new THREE.TorusGeometry(r, 0.008, 6, 40), steel, false, [0, y, 0])); d.children.at(-1)!.rotation.x = Math.PI / 2; }
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; d.add(mesh(new THREE.BoxGeometry(0.012, h * 0.7, 0.018), steel, false, [Math.cos(a) * (r + 0.01), 0, Math.sin(a) * (r + 0.01)])); }
      g.add(d); return d;
    };
    const stand = (x: number, z: number, h: number) => g.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, h, 8), steel, s, [x, h / 2, z]));
    const cymbal = (r: number, x: number, y: number, z: number, tilt = 0.12) => { stand(x, z, y); const c = mesh(new THREE.CylinderGeometry(r, r * 0.95, 0.008, 48), cym, s, [x, y, z]); c.rotation.x = tilt; g.add(c); };
    drum(0.28, 0.42, [0, 0.29, 0.05], [Math.PI / 2, 0, 0]);                 // kick
    drum(0.18, 0.15, [-0.42, 0.62, 0.25], [0.2, 0, 0]); stand(-0.42, 0.25, 0.55);   // snare
    drum(0.13, 0.12, [-0.17, 0.78, 0.0], [0.35, 0, 0.1]); drum(0.15, 0.13, [0.17, 0.78, 0.0], [0.35, 0, -0.1]);   // rack toms
    drum(0.2, 0.36, [0.55, 0.45, 0.3]); for (const [x, z] of [[0.38, 0.15], [0.72, 0.15], [0.55, 0.5]]) stand(x, z, 0.3);   // floor tom
    cymbal(0.18, -0.72, 0.85, 0.35, 0); cymbal(0.18, -0.72, 0.87, 0.35, 0);    // hi-hat
    cymbal(0.24, -0.6, 1.2, -0.25); cymbal(0.3, 0.75, 1.25, -0.2); cymbal(0.22, 0.2, 1.3, -0.4, 0.25);
    const throne = new THREE.Group(); throne.position.set(0, 0, -0.55); model('models/stool/metal_stool_01.gltf', throne, 0.85, s); g.add(throne);
    g.scale.setScalar(o.w / 1.6);
    return g;
  },
  person: (o, s) => B.mic(o, s),               // older shows had performers: a mic stands in their place
};

export function build(o: StageObj, shadows: boolean): THREE.Group | null {
  return B[o.type]?.(o, shadows) ?? null;
}
