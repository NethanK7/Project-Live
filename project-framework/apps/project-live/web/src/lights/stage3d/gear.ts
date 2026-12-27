// Everything that stands on (or hangs over) the stage, as detailed models: truss, risers, scenery,
// LED-free set pieces and the band's gear (drums, amps, guitars, keys, piano, a DJ booth, mics,
// wedges, speakers). Each builder returns a group standing on y = 0, facing the audience (+z), sized
// to the object's w × h × d in metres, in its own colour when it has one.
import * as THREE from 'three';
import { blackMetal, brass, chrome, flakePaint, grilleCloth, model, plastic, scanned, tolex } from './assets';
import type { StageObj } from './presets';

type B = (o: StageObj, shadows: boolean) => THREE.Group;
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, s: boolean, at: [number, number, number] = [0, 0, 0]) => {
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
  guitar: (o, s) => {                          // an electric guitar on a stand
    const g = new THREE.Group(), k = o.h / 1.05, body = new THREE.Shape();
    body.moveTo(0, 0); body.bezierCurveTo(0.2, 0, 0.21, 0.16, 0.15, 0.22); body.bezierCurveTo(0.12, 0.26, 0.15, 0.33, 0.17, 0.38);
    body.bezierCurveTo(0.18, 0.46, 0.08, 0.47, 0.05, 0.42); body.lineTo(-0.05, 0.42); body.bezierCurveTo(-0.08, 0.47, -0.18, 0.46, -0.17, 0.38);
    body.bezierCurveTo(-0.15, 0.33, -0.12, 0.26, -0.15, 0.22); body.bezierCurveTo(-0.21, 0.16, -0.2, 0, 0, 0);
    const paint = flakePaint(tint(o, 0x8a1020), 0.35), wood = new THREE.MeshStandardMaterial({ ...scanned('wood', 0.3), roughness: 0.5 });
    const gtr = new THREE.Group();
    const b = mesh(new THREE.ExtrudeGeometry(body, { depth: 0.045, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 }), paint, s); b.position.z = -0.022; gtr.add(b);
    gtr.add(mesh(new THREE.BoxGeometry(0.05, 0.46, 0.025), wood, s, [0, 0.64, 0.01]), mesh(new THREE.BoxGeometry(0.08, 0.17, 0.018), paint, s, [0, 0.95, 0.005]));
    gtr.add(mesh(new THREE.BoxGeometry(0.11, 0.08, 0.012), plastic(0xf2f2f2), false, [0, 0.2, 0.032]), mesh(new THREE.BoxGeometry(0.07, 0.03, 0.014), chrome(), false, [0, 0.1, 0.03]));
    for (let i = 0; i < 6; i++) gtr.add(mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.8, 4), chrome(), false, [-0.012 + i * 0.005, 0.5, 0.03]));
    gtr.scale.setScalar(k); gtr.position.set(0, 0.08 * k, 0); gtr.rotation.x = -0.12; g.add(gtr);
    const leg = (a: number) => { const m = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.35, 6), blackMetal(), s, [Math.sin(a) * 0.12, 0.05, Math.cos(a) * 0.12 - 0.05]); m.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2); return m; };
    g.add(leg(0), leg(2.1), leg(-2.1), mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.6 * k, 6), blackMetal(), s, [0, 0.4 * k, -0.08]));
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
