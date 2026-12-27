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
