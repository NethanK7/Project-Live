// Lighting positions: one click adds a classic position for this stage, as a lighting designer would
// rig it (angles from the McCandless method and common concert practice; rules of thumb, not
// standards). Each returns the structure to add and the fixtures to patch, place and aim.
//   rot = [tilt, turn] in degrees: 0 hangs straight down, +tilt aims upstage, -tilt aims at the
//   audience, 90 points sideways, 180 points up; +turn swings the beam toward stage left (-x).
import { obj, type Stage, type StageObj } from './presets';

export type Rig = { objects: StageObj[]; fixtures: { profile: string; pos: [number, number, number]; rot: [number, number] | null }[]; group: string };
const across = (n: number, w: number) => Array.from({ length: n }, (_, i) => -w / 2 + w * (i + 0.5) / n);
const trusses = (st: Stage) => st.objects.filter(o => o.type === 'truss' && Math.abs(o.ry % 180) < 1).sort((a, b) => b.z - a.z);

export const POSITIONS: Record<string, { title: string; hint: string; make: (st: Stage) => Rig }> = {
  front: { title: 'Front light', hint: 'Profiles on a FOH truss at 45°: faces lit for the audience and cameras', make: st => {
    const z = st.depth / 2 + 4, y = st.deck + 6.5, t = obj('truss', 0, y, z, { w: st.width, name: 'FOH truss' });
    return { group: 'Front light', objects: [t], fixtures: across(6, st.width * 0.85).map(x => ({ profile: 'ers', pos: [x, y - 0.35, z], rot: [45, 0] })) };
  } },
  back: { title: 'Back light', hint: 'Zoom washes upstage, aimed at the band\'s backs: the halo that lifts them off the set', make: st => {
    const t = trusses(st).at(-1), y = t ? t.y : st.deck + 6, z = t ? t.z : -st.depth / 2 + 0.8;
    return { group: 'Back light', objects: t ? [] : [obj('truss', 0, y, z, { w: st.width, name: 'Back truss' })],
      fixtures: across(6, (t?.w ?? st.width) * 0.85).map(x => ({ profile: 'zoomwash', pos: [x, y - 0.35, z + 0.4], rot: [-40, 0] })) };
  } },
  side: { title: 'Side booms', hint: 'Towers off each side with lamps at shin, mid and head height: dance light', make: st => {
    const out: Rig = { group: 'Side booms', objects: [], fixtures: [] };
    for (const side of [-1, 1]) for (const z of [-st.depth / 4, st.depth / 4]) {
      const x = side * (st.width / 2 + 0.7);
      out.objects.push(obj('tower', x, st.deck, z, { h: 3, name: `Boom ${side < 0 ? 'left' : 'right'}` }));
      for (const h of [0.45, 1.3, 2.3]) out.fixtures.push({ profile: 'drgbw', pos: [x - side * 0.25, st.deck + h, z], rot: [90, side < 0 ? -90 : 90] });
    }
    return out;
  } },
  floor: { title: 'Floor package', hint: 'Beam heads on the deck along the upstage line, firing up through the haze', make: st => ({ group: 'Floor package', objects: [],
    fixtures: across(6, st.width * 0.8).map(x => ({ profile: 'beam', pos: [x, st.deck + 0.05, -st.depth / 2 + 1], rot: [180, 0] })) }) },
  blinders: { title: 'Audience blinders', hint: 'Blinders on the downstage edge, aimed at the crowd for the big hits', make: st => {
    const t = trusses(st)[0], y = t ? t.y : st.deck + 5, z = t ? t.z : st.depth / 2 - 0.3;
    return { group: 'Blinders', objects: t ? [] : [obj('truss', 0, y, z, { w: st.width, name: 'Front truss' })],
      fixtures: across(4, (t?.w ?? st.width) * 0.8).map(x => ({ profile: 'blinder2', pos: [x, y - 0.4, z + 0.3], rot: [-70, 0] })) };
  } },
  cyc: { title: 'Cyc wash', hint: 'Floods on the floor along the back, washing the back wall in colour', make: st => ({ group: 'Cyc', objects: [],
    fixtures: across(Math.max(4, Math.round(st.width / 2)), st.width * 0.9).map(x => ({ profile: 'cyc', pos: [x, st.deck, -st.depth / 2 + 0.35], rot: null })) }) },
  follow: { title: 'Followspots', hint: 'Two followspots out front, picking out the lead', make: st => ({ group: 'Followspots', objects: [],
    fixtures: [-1, 1].map(s => ({ profile: 'follow', pos: [s * 4, st.deck + 5, st.depth / 2 + 14], rot: [72, s * 12] })) }) },
  tubes: { title: 'Pixel tubes', hint: 'A curtain of pixel tubes hanging upstage', make: st => {
    const t = trusses(st).at(-1), y = t ? t.y : st.deck + 5, z = t ? t.z : -st.depth / 2 + 0.8;
    return { group: 'Pixel tubes', objects: t ? [] : [obj('truss', 0, y, z, { w: st.width, name: 'Tube truss' })],
      fixtures: across(10, (t?.w ?? st.width) * 0.9).map(x => ({ profile: 'tube', pos: [x, y - 0.2, z - 0.3], rot: null })) };
  } },
  fx: { title: 'CO₂ & sparks', hint: 'CO₂ jets and cold-spark machines along the downstage edge', make: st => ({ group: 'Effects', objects: [],
    fixtures: [-1, 1].flatMap(s => [{ profile: 'co2', pos: [s * (st.width / 2 - 0.8), st.deck, st.depth / 2 - 0.5], rot: null },
      { profile: 'spark', pos: [s * (st.width / 2 - 2.2), st.deck, st.depth / 2 - 0.5], rot: null }]) as Rig['fixtures'] }) },
};

/** Instrument + lighting combos: drop real gear onto the deck wired to matched DMX fixtures & a group. */
export const COMBOS: Record<string, { title: string; hint: string; make: (st: Stage) => Rig }> = {
  drumrig: { title: 'Drums + back ring', hint: 'Drum riser, 5-piece kit, 4 beam movers fanning behind & twin wash lights', make: st => {
    const z = -st.depth / 2 + 1.8, y = st.deck;
    return {
      group: 'Drums',
      objects: [obj('riser', 0, y, z, { w: 3.2, d: 2.2, name: 'Drum riser' }), obj('drums', 0, y + 0.4, z, { name: 'Drum kit' })],
      fixtures: [
        ...[-1.8, -0.6, 0.6, 1.8].map(x => ({ profile: 'beam', pos: [x, y + 0.05, z - 1.35] as [number, number, number], rot: [162, x * -10] as [number, number] })),
        ...[-1.3, 1.3].map(x => ({ profile: 'zoomwash', pos: [x, y + 4.4, z + 0.5] as [number, number, number], rot: [-18, x * -12] as [number, number] })),
      ],
    };
  } },
  acousticrig: { title: 'Acoustic duo', hint: 'Two acoustic guitars, boom mics, wedges, warm front keys & soft amber wash', make: st => {
    const z = st.depth / 2 - 2.4, y = st.deck;
    return {
      group: 'Acoustic',
      objects: [
        obj('acoustic', -1.8, y, z - 0.5, { name: 'Acoustic 1', ry: 12 }), obj('acoustic', 1.8, y, z - 0.5, { name: 'Acoustic 2', ry: -12, color: '#9c6234' }),
        obj('mic', -1.4, y, z + 0.25, { ry: 180, name: 'Vocal 1' }), obj('mic', 1.4, y, z + 0.25, { ry: 180, name: 'Vocal 2' }),
        obj('wedge', -1.4, y, z + 1.05, { ry: 180 }), obj('wedge', 1.4, y, z + 1.05, { ry: 180 }),
      ],
      fixtures: [
        ...[-1.5, 1.5].map(x => ({ profile: 'ers', pos: [x, y + 4.8, z + 3.2] as [number, number, number], rot: [48, 0] as [number, number] })),
        ...[-2.2, 2.2].map(x => ({ profile: 'drgbw', pos: [x, y + 0.05, z - 0.9] as [number, number, number], rot: [165, 0] as [number, number] })),
      ],
    };
  } },
  guitarstack: { title: 'Guitar hero rig', hint: '4×12 amp stack, S-style & LP electrics, floor uplight & overhead spot', make: st => {
    const x = -Math.min(3.2, st.width * 0.28), z = -st.depth / 2 + 2.1, y = st.deck;
    return {
      group: 'Guitar rig',
      objects: [
        obj('amp', x, y, z, { name: 'Guitar stack' }),
        obj('electric', x - 0.85, y, z + 0.75, { ry: 18, name: 'S-style electric' }),
        obj('lespaul', x + 0.85, y, z + 0.75, { ry: -18, name: 'LP-style electric' }),
      ],
      fixtures: [
        { profile: 'spot16', pos: [x, y + 4.8, z + 1.6], rot: [22, 0] },
        { profile: 'drgbw', pos: [x - 0.55, y + 0.05, z + 0.5], rot: [158, -15] },
        { profile: 'drgbw', pos: [x + 0.55, y + 0.05, z + 0.5], rot: [158, 15] },
      ],
    };
  } },
  bassrig: { title: 'Bass rig', hint: 'Tall 8×10 bass stack, 4-string bass, deep floor uplights & overhead wash', make: st => {
    const x = Math.min(3.2, st.width * 0.28), z = -st.depth / 2 + 2.1, y = st.deck;
    return {
      group: 'Bass rig',
      objects: [
        obj('bassamp', x, y, z, { name: 'Bass 8×10 stack' }),
        obj('bass', x - 0.85, y, z + 0.75, { ry: 16, name: 'Bass guitar', color: '#16396e' }),
      ],
      fixtures: [
        { profile: 'zoomwash', pos: [x, y + 4.8, z + 1.5], rot: [20, 0] },
        { profile: 'drgbw', pos: [x - 0.45, y + 0.05, z + 0.45], rot: [162, -10] },
        { profile: 'drgbw', pos: [x + 0.45, y + 0.05, z + 0.45], rot: [162, 10] },
      ],
    };
  } },
  keysrig: { title: 'Keys & synth rig', hint: 'Dual-tier synth rig, overhead pixel bar & twin wash movers framing the keys', make: st => {
    const x = Math.min(3.4, st.width * 0.3), z = -st.depth / 2 + 2.8, y = st.deck;
    return {
      group: 'Keys rig',
      objects: [obj('synth', x, y, z, { ry: -24, name: 'Dual synth' }), obj('wedge', x - 0.75, y, z + 0.9, { ry: 155 })],
      fixtures: [
        { profile: 'bar8', pos: [x, y + 4.2, z - 0.3], rot: [15, -24] },
        { profile: 'zoomwash', pos: [x - 1.1, y + 4.5, z + 0.8], rot: [24, -20] },
        { profile: 'zoomwash', pos: [x + 1.1, y + 4.5, z + 0.8], rot: [24, 20] },
      ],
    };
  } },
  djrig: { title: 'DJ booth + strobes', hint: 'DJ booth, twin wedges, rear pixel bar, beam movers & beat strobes', make: st => {
    const z = 0.2, y = st.deck;
    return {
      group: 'DJ rig',
      objects: [obj('dj', 0, y, z, { name: 'DJ booth' }), obj('wedge', -0.9, y, z + 1.0, { ry: 180 }), obj('wedge', 0.9, y, z + 1.0, { ry: 180 })],
      fixtures: [
        { profile: 'bar8', pos: [0, y + 0.05, z - 0.8], rot: [180, 0] },
        { profile: 'beam', pos: [-1.45, y + 0.05, z - 0.65], rot: [162, 18] },
        { profile: 'beam', pos: [1.45, y + 0.05, z - 0.65], rot: [162, -18] },
        { profile: 'strobe', pos: [-1.1, y + 4.4, z + 0.6], rot: [-18, 0] },
        { profile: 'strobe', pos: [1.1, y + 4.4, z + 0.6], rot: [-18, 0] },
      ],
    };
  } },
};

/** Points along a truss (or around a ring) for `n` fixtures, hung just under it. */
export function alongTruss(t: StageObj, n: number, drop = 0.35): [number, number, number][] {
  if (t.type === 'ring') return Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [t.x + Math.cos(a) * t.w / 2, t.y - drop, t.z + Math.sin(a) * t.w / 2]; });
  const a = t.ry * Math.PI / 180;
  return across(n, t.w * 0.92).map(lx => [t.x + Math.cos(a) * lx, t.y - drop, t.z - Math.sin(a) * lx]);
}
/** A fixture near a truss clips onto it: the closest point under the truss, or null if none is near. */
export function snapToTruss(p: [number, number, number], st: Stage): [number, number, number] | null {
  let best: [number, number, number] | null = null, bd = 0.7;
  for (const t of st.objects.filter(o => o.type === 'truss')) {
    const a = t.ry * Math.PI / 180, ux = Math.cos(a), uz = -Math.sin(a);
    const lx = Math.max(-t.w / 2, Math.min(t.w / 2, (p[0] - t.x) * ux + (p[2] - t.z) * uz));
    const q: [number, number, number] = [t.x + ux * lx, t.y - 0.35, t.z + uz * lx];
    const d = Math.hypot(p[0] - q[0], p[2] - q[2]);
    if (d < bd && Math.abs(p[1] - q[1]) < 1.2) { bd = d; best = q.map(v => Math.round(v * 1000) / 1000) as [number, number, number]; }
  }
  return best;
}

/** Pan and tilt (0..1) that aim a moving head hung at `pos`, turned by `rot`, at `target`: the inverse of
 *  how the 3D view (and the DMX) moves a head: pan over 540°, tilt over 270°, 0.5 = straight down. */
export function aim(pos: number[], rot: number[] | null, target: number[]) {
  const D = Math.PI / 180;
  let [x, y, z] = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
  const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
  if (rot) {                                         // into the fixture's own frame: undo its turn, then its tilt
    const yw = -rot[1] * D, tl = -rot[0] * D;
    [x, z] = [x * Math.cos(yw) + z * Math.sin(yw), -x * Math.sin(yw) + z * Math.cos(yw)];
    [y, z] = [y * Math.cos(tl) - z * Math.sin(tl), y * Math.sin(tl) + z * Math.cos(tl)];
  }
  // the head points along Ry(yaw)·Rx(a)·(0,-1,0) = (-sin a sin yaw, -cos a, -sin a cos yaw), with a = -(tilt-0.5)·270°
  const s = Math.hypot(x, z), a = Math.atan2(s, -y), yaw = s > 1e-6 ? Math.atan2(-x, -z) : 0;
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return { pan: clamp(0.5 + yaw / (540 * D)), tilt: clamp(0.5 - a / (270 * D)) };
}
