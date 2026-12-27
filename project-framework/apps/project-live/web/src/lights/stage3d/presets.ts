// Stage presets: the common kinds of performance space, each a starting point for the Stage designer.
//   end stage     the audience on one side (most concerts)       proscenium  a theatre's framed stage, curtains
//   thrust        the stage reaches into the audience             in the round  audience all around
//   T-stage       a catwalk to a B-stage in the crowd             festival     a roof, towers, a full LED wall
//   arena · club / DJ · worship · TV studio · conference · traverse / runway · black box · amphitheatre · pub stage
// Metres: x across (0 = centre), y up from the floor, z toward the audience (0 = middle of the deck).
export type ObjType = 'truss' | 'ring' | 'tower' | 'led' | 'screen' | 'riser' | 'steps' | 'column' | 'flat' | 'drums' | 'keys' | 'synth' | 'piano'
  | 'amp' | 'bassamp' | 'guitar' | 'acoustic' | 'electric' | 'lespaul' | 'bass' | 'mic' | 'wedge' | 'dj' | 'speaker' | 'person';
export type Content = 'look' | 'slides' | 'colour' | 'media' | 'off';
export type Shape = 'end' | 'thrust' | 'round' | 'tstage';
export type StageObj = { id: string; type: ObjType; name: string; x: number; y: number; z: number; w: number; h: number; d: number; ry: number;
  color?: string | null; content?: Content; media?: string | null };
export type Stage = { preset: string; shape: Shape; width: number; depth: number; deck: number; floor: string; wall: string; haze: number; objects: StageObj[] };

let n = 0;
const id = () => 's' + Date.now().toString(36).slice(-4) + (n++).toString(36);
export const SIZES: Record<ObjType, [number, number, number]> = {
  truss: [8, 0.3, 0.3], ring: [4, 0.3, 4], tower: [0.3, 5, 0.3], led: [4, 2.25, 0.12], screen: [3.2, 1.8, 0.05], riser: [3, 0.4, 2], steps: [1.5, 0.6, 1],
  column: [0.6, 4, 0.6], flat: [4, 3, 0.1], drums: [1.6, 1.2, 1.4], keys: [1.3, 1, 0.5], synth: [1.35, 1.28, 0.62], piano: [1.5, 1, 1.9],
  amp: [0.75, 1.5, 0.4], bassamp: [0.68, 1.65, 0.46], guitar: [0.4, 1.05, 0.3], acoustic: [0.42, 1.08, 0.34], electric: [0.4, 1.06, 0.3],
  lespaul: [0.4, 1.05, 0.3], bass: [0.42, 1.22, 0.32], mic: [0.4, 1.6, 0.4], wedge: [0.6, 0.35, 0.5], dj: [2, 1.05, 0.8], speaker: [0.7, 1.4, 0.6], person: [0.4, 1.6, 0.4],
};
export const NAMES: Record<ObjType, string> = { truss: 'Truss', ring: 'Ring truss', tower: 'Truss tower', led: 'LED wall', screen: 'Screen', riser: 'Riser', steps: 'Steps',
  column: 'Column', flat: 'Scenic flat', drums: 'Drum kit', keys: 'Keyboard', synth: 'Dual synth', piano: 'Grand piano',
  amp: 'Guitar amp', bassamp: 'Bass amp', guitar: 'Electric guitar', acoustic: 'Acoustic guitar', electric: 'Electric (S-style)',
  lespaul: 'Electric (LP-style)', bass: 'Bass guitar', mic: 'Mic stand', wedge: 'Wedge monitor', dj: 'DJ booth', speaker: 'Speaker', person: 'Mic stand' };
export function obj(type: ObjType, x: number, y: number, z: number, more: Partial<StageObj> = {}): StageObj {
  const [w, h, d] = SIZES[type];
  return { id: id(), type, name: NAMES[type], x, y, z, w, h, d, ry: 0, ...(type === 'led' || type === 'screen' ? { content: 'look' as const, media: null } : {}), color: null, ...more };
}

/** A band's backline on a deck at height `y`: drum riser, amps, keys, mics with wedges. */
function band(y: number, depth: number, { mics = 3, keys = true, piano = false, front = 1.4 } = {}): StageObj[] {
  const back = -depth / 2 + 1.5, out: StageObj[] = [obj('riser', 0, y, back, { w: 3, d: 2.2, name: 'Drum riser' }), obj('drums', 0, y + 0.4, back)];
  out.push(obj('amp', -2.6, y, back + 0.2, { name: 'Guitar amp' }), obj('bassamp', 2.6, y, back + 0.2, { name: 'Bass amp', color: '#1a1d26' }));
  out.push(obj('electric', -2.0, y, back + 0.9, { name: 'Electric guitar' }), obj('bass', 2.0, y, back + 0.9, { name: 'Bass guitar', color: '#1b3a7a' }));
  if (keys) out.push(obj('keys', 3.6, y, back + 1.6, { ry: -25 }));
  if (piano) out.push(obj('piano', -3.6, y, back + 1.8, { ry: 20 }));
  const xs = mics === 5 ? [-3, -1.5, 0, 1.5, 3] : mics === 1 ? [0] : [-2.4, 0, 2.4];
  for (const x of xs) out.push(obj('mic', x, y, front, { ry: 180 }), obj('wedge', x, y, front + 0.85, { ry: 180 }));
  return out;
}
const pa = (x: number, z: number, h = 1.4, name = 'PA') => [obj('speaker', -x, 0, z, { h, name: `${name} left` }), obj('speaker', x, 0, z, { h, name: `${name} right` })];

export const PRESETS: Record<string, { title: string; hint: string; make: () => Stage }> = {
  concert: { title: 'End stage', hint: 'The classic concert: audience in front, LED wall behind', make: () => ({ preset: 'concert', shape: 'end', width: 14, depth: 8, deck: 1.2, floor: 'blackdeck', wall: 'black', haze: 0.7, objects: [
    obj('truss', 0, 7, 3, { w: 14, name: 'Front truss' }), obj('truss', 0, 7, -0.5, { w: 14, name: 'Mid truss' }), obj('truss', 0, 7, -3.4, { w: 14, name: 'Back truss' }),
    obj('led', 0, 2.2, -3.9, { w: 9, h: 5.06, name: 'Upstage LED wall' }), ...band(1.2, 8), ...pa(8.2, 4.5, 1.8)] }) },
  club: { title: 'Club / DJ', hint: 'A low stage, DJ booth, LED wall and towers', make: () => ({ preset: 'club', shape: 'end', width: 10, depth: 5, deck: 0.5, floor: 'gloss', wall: 'brick', haze: 0.85, objects: [
    obj('truss', 0, 4.6, 1.8, { w: 10 }), obj('truss', 0, 4.6, -1.6, { w: 10 }), obj('tower', -4.6, 0.5, 1.8, { h: 4.1 }), obj('tower', 4.6, 0.5, 1.8, { h: 4.1 }),
    obj('led', 0, 1.6, -2.4, { w: 7, h: 2.6, name: 'LED wall' }), obj('dj', 0, 0.5, 0.2), obj('wedge', -0.8, 0.5, 1.2, { ry: 180 }), obj('wedge', 0.8, 0.5, 1.2, { ry: 180 }), ...pa(6, 2.5, 1.6)] }) },
  proscenium: { title: 'Proscenium', hint: 'A theatre: framed stage, house curtain, FOH truss', make: () => ({ preset: 'proscenium', shape: 'end', width: 12, depth: 9, deck: 1, floor: 'wood', wall: 'curtain', haze: 0.35, objects: [
    obj('flat', -7.5, 0, 4.5, { w: 3, h: 9, color: '#1b0d10', name: 'Proscenium left' }), obj('flat', 7.5, 0, 4.5, { w: 3, h: 9, color: '#1b0d10', name: 'Proscenium right' }),
    obj('flat', 0, 7.2, 4.5, { w: 18, h: 1.8, color: '#1b0d10', name: 'Proscenium header' }),
    obj('truss', 0, 7.5, 8, { w: 14, name: 'FOH truss' }), obj('truss', 0, 6.5, 1.5, { w: 12, name: 'First electric' }), obj('truss', 0, 6.5, -2.5, { w: 12, name: 'Second electric' }),
    obj('piano', -2.5, 1, 0, { ry: 30 }), obj('mic', 1, 1, 2, { ry: 180 })] }) },
  thrust: { title: 'Thrust', hint: 'The stage reaches into the audience on three sides', make: () => ({ preset: 'thrust', shape: 'thrust', width: 12, depth: 7, deck: 1, floor: 'blackdeck', wall: 'curtain', haze: 0.5, objects: [
    obj('truss', 0, 7, 5.5, { w: 8, name: 'Thrust truss' }), obj('truss', 0, 7, 1.5, { w: 12 }), obj('truss', 0, 7, -2.5, { w: 12 }),
    obj('truss', -4.2, 7, 5, { w: 5, ry: 90, name: 'Side left' }), obj('truss', 4.2, 7, 5, { w: 5, ry: 90, name: 'Side right' }),
    ...band(1, 7, { mics: 1, front: 5 })] }) },
  round: { title: 'In the round', hint: 'A round stage, audience all around, ring truss', make: () => ({ preset: 'round', shape: 'round', width: 12, depth: 12, deck: 1.2, floor: 'gloss', wall: 'black', haze: 0.75, objects: [
    obj('ring', 0, 8, 0, { w: 10, d: 10, name: 'Outer ring' }), obj('ring', 0, 8.6, 0, { w: 5, d: 5, name: 'Inner ring' }),
    obj('riser', 0, 1.2, 0, { w: 2.6, d: 2.6, name: 'Centre riser' }), obj('drums', 0, 1.6, 0),
    obj('keys', -2.8, 1.2, 1.2, { ry: 60 }), obj('amp', 2.6, 1.2, -1.6, { ry: -120 }), obj('guitar', 2.4, 1.2, 1.6, { ry: -60 }),
    ...[0, 90, 180, 270].map(a => obj('mic', Math.sin(a * Math.PI / 180) * 4.3, 1.2, Math.cos(a * Math.PI / 180) * 4.3, { ry: a }))] }) },
  tstage: { title: 'T-stage', hint: 'A main stage with a catwalk to a B-stage in the crowd', make: () => ({ preset: 'tstage', shape: 'tstage', width: 16, depth: 8, deck: 1.4, floor: 'gloss', wall: 'black', haze: 0.8, objects: [
    obj('truss', 0, 8, 3, { w: 16 }), obj('truss', 0, 8, -2.5, { w: 16 }), obj('ring', 0, 8, 12, { w: 6, d: 6, name: 'B-stage ring' }),
    obj('led', 0, 2.4, -4.3, { w: 12, h: 6.75, name: 'Main LED wall' }), obj('led', -9.5, 3, 1, { w: 3, h: 5.3, ry: 20, name: 'IMAG left' }), obj('led', 9.5, 3, 1, { w: 3, h: 5.3, ry: -20, name: 'IMAG right' }),
    ...band(1.4, 8), obj('mic', 0, 1.4, 12, { ry: 180, name: 'B-stage mic' })] }) },
  festival: { title: 'Festival', hint: 'Roof, towers, a full LED back wall, big PA', make: () => ({ preset: 'festival', shape: 'end', width: 18, depth: 12, deck: 2, floor: 'gloss', wall: 'led', haze: 0.9, objects: [
    obj('truss', 0, 12, 5.5, { w: 19 }), obj('truss', 0, 12, 1.8, { w: 19 }), obj('truss', 0, 12, -1.8, { w: 19 }), obj('truss', 0, 12, -5.5, { w: 19 }),
    obj('tower', -9.6, 0, 5.5, { h: 12 }), obj('tower', 9.6, 0, 5.5, { h: 12 }), obj('tower', -9.6, 0, -5.5, { h: 12 }), obj('tower', 9.6, 0, -5.5, { h: 12 }),
    obj('ring', 0, 9, 0, { w: 7, d: 7, name: 'Centre ring' }), ...band(2, 12), ...pa(11.5, 6, 3.2, 'PA stack')] }) },
  arena: { title: 'Arena', hint: 'A big end stage, centre LED, two IMAG walls, line arrays', make: () => ({ preset: 'arena', shape: 'thrust', width: 20, depth: 12, deck: 1.6, floor: 'blackdeck', wall: 'black', haze: 0.8, objects: [
    obj('truss', 0, 11, 4.5, { w: 20 }), obj('truss', 0, 11, 0, { w: 20 }), obj('truss', 0, 11, -4.5, { w: 20 }),
    obj('led', 0, 3.4, -5.8, { w: 14, h: 7.875, name: 'Centre LED wall' }), obj('led', -12.4, 3, 3, { w: 4, h: 7, ry: 15, name: 'IMAG left' }), obj('led', 12.4, 3, 3, { w: 4, h: 7, ry: -15, name: 'IMAG right' }),
    ...band(1.6, 12, { mics: 3, keys: true }), obj('speaker', -11, 7.5, 5.5, { h: 5, name: 'Line array left' }), obj('speaker', 11, 7.5, 5.5, { h: 5, name: 'Line array right' })] }) },
  worship: { title: 'Worship', hint: 'Wide wood stage, steps, lyric screens, piano', make: () => ({ preset: 'worship', shape: 'end', width: 14, depth: 7, deck: 0.9, floor: 'wood', wall: 'curtain', haze: 0.45, objects: [
    obj('truss', 0, 6, 3.6, { w: 14, name: 'Front truss' }), obj('truss', 0, 6, -2.2, { w: 14, name: 'Back truss' }),
    obj('screen', -8.6, 2.6, 2, { ry: 25, content: 'slides', name: 'Lyrics left' }), obj('screen', 8.6, 2.6, 2, { ry: -25, content: 'slides', name: 'Lyrics right' }),
    obj('steps', 0, 0, 4.0, { w: 3, h: 0.9, d: 1.2, name: 'Front steps' }), obj('led', 0, 1.2, -3.35, { w: 7, h: 3.9, content: 'slides', name: 'Centre LED wall' }),
    ...band(0.9, 7, { mics: 5, piano: true })] }) },
  studio: { title: 'TV studio', hint: 'A low set, a lit backdrop, columns, studio floor', make: () => ({ preset: 'studio', shape: 'round', width: 9, depth: 9, deck: 0.3, floor: 'gloss', wall: 'led', haze: 0.2, objects: [
    obj('truss', 0, 6, 3, { w: 12 }), obj('truss', 0, 6, 0, { w: 12 }), obj('truss', 0, 6, -3, { w: 12 }),
    obj('column', -4, 0.3, -2.5, { h: 3.5 }), obj('column', 4, 0.3, -2.5, { h: 3.5 }), obj('keys', -1.4, 0.3, -0.4), obj('mic', 0.8, 0.3, 0.8, { ry: 180 })] }) },
  traverse: { title: 'Traverse / runway', hint: 'A long catwalk, audience on both sides, screens at each end', make: () => ({ preset: 'traverse', shape: 'end', width: 4, depth: 24, deck: 0.8, floor: 'gloss', wall: 'black', haze: 0.6, objects: [
    obj('truss', -2.6, 6, 0, { w: 24, ry: 90, name: 'Runway truss left' }), obj('truss', 2.6, 6, 0, { w: 24, ry: 90, name: 'Runway truss right' }),
    obj('led', 0, 1.6, -12.4, { w: 6, h: 3.4, name: 'End screen' }), obj('led', 0, 1.6, 12.4, { w: 6, h: 3.4, ry: 180, name: 'Far screen' }),
    ...pa(5, -11, 1.6)] }) },
  blackbox: { title: 'Black box', hint: 'A bare studio: floor-level playing space under a pipe grid', make: () => ({ preset: 'blackbox', shape: 'end', width: 10, depth: 10, deck: 0, floor: 'blackdeck', wall: 'black', haze: 0.3, objects: [
    ...[-4, -2, 0, 2, 4].map((z, i) => obj('truss', 0, 5, z, { w: 12, name: `Pipe ${i + 1}` })),
    obj('keys', -2, 0, -1), obj('mic', 0.5, 0, 1, { ry: 180 }), obj('guitar', 2, 0, -1.5)] }) },
  amphitheatre: { title: 'Amphitheatre', hint: 'An outdoor shell: a curved acoustic shell around a wood stage', make: () => ({ preset: 'amphitheatre', shape: 'end', width: 15, depth: 10, deck: 1.2, floor: 'wood', wall: 'black', haze: 0.25, objects: [
    ...Array.from({ length: 7 }, (_, i) => { const a = (i - 3) * 0.33; return obj('flat', Math.sin(a) * 9, 1.2, -Math.cos(a) * 9 + 4, { w: 3.1, h: 8 - Math.abs(i - 3) * 0.7, ry: -a * 180 / Math.PI, color: '#cfc6b4', name: `Shell ${i + 1}` }); }),
    obj('truss', 0, 8, 2.5, { w: 14 }), obj('truss', 0, 8.5, -1.5, { w: 12 }),
    obj('screen', -10, 2.5, 4, { w: 4, h: 2.25, ry: 30, content: 'slides', name: 'IMAG left' }), obj('screen', 10, 2.5, 4, { w: 4, h: 2.25, ry: -30, content: 'slides', name: 'IMAG right' }),
    ...band(1.2, 10, { piano: true })] }) },
  pub: { title: 'Pub stage', hint: 'A small low stage in a bar: one truss, a tight backline', make: () => ({ preset: 'pub', shape: 'end', width: 5, depth: 3.5, deck: 0.4, floor: 'wood', wall: 'brick', haze: 0.2, objects: [
    obj('truss', 0, 3, 1.2, { w: 5 }), obj('drums', 0, 0.4, -1, { w: 1.4 }), obj('amp', -1.7, 0.4, -1.1), obj('amp', 1.7, 0.4, -1.1, { color: '#1a1d26', name: 'Bass amp' }),
    obj('mic', 0, 0.4, 1.1, { ry: 180 }), obj('wedge', 0, 0.4, 1.6, { ry: 180 }), ...pa(3.2, 1.5, 1.2)] }) },
  conference: { title: 'Conference', hint: 'A lectern stage with two screens', make: () => ({ preset: 'conference', shape: 'end', width: 10, depth: 4, deck: 0.6, floor: 'rubber', wall: 'black', haze: 0.1, objects: [
    obj('truss', 0, 5, 2.4, { w: 12 }), obj('screen', -3.4, 1.6, -1.8, { w: 3.6, h: 2, content: 'slides', name: 'Screen left' }), obj('screen', 3.4, 1.6, -1.8, { w: 3.6, h: 2, content: 'slides', name: 'Screen right' }),
    obj('flat', 0, 0.6, -1.9, { w: 3, h: 2.6, color: '#0e2a5a', name: 'Backdrop' }), obj('mic', 0, 0.6, 0.8, { ry: 180, name: 'Lectern mic' })] }) },
};

/** Where each fixture should hang: movers spread on the front truss, pars on the others, strobes in the middle. */
export function hang(stage: Stage, fixtures: { id: number; kind: string }[]): Map<number, [number, number, number]> {
  const trusses = stage.objects.filter(o => o.type === 'truss' && Math.abs(o.ry % 180) < 1).sort((a, b) => b.z - a.z);
  const out = new Map<number, [number, number, number]>();
  const rings = stage.objects.filter(o => o.type === 'ring');
  if (!trusses.length && rings.length) {                // in the round: around the ring
    const r = rings[0];
    fixtures.forEach((f, i) => { const a = i / fixtures.length * Math.PI * 2; out.set(f.id, [r.x + Math.cos(a) * r.w / 2, r.y - 0.35, r.z + Math.sin(a) * r.w / 2]); });
    return out;
  }
  if (!trusses.length) return out;
  const front = trusses[0], rest = trusses.length > 1 ? trusses.slice(1) : trusses;
  const spread = (list: { id: number }[], t: StageObj, drop = 0.35, dz = 0) =>
    list.forEach((f, i) => out.set(f.id, [t.x - t.w / 2 + t.w * (i + 1) / (list.length + 1), t.y - drop, t.z + dz]));
  spread(fixtures.filter(f => f.kind === 'mover'), front, 0.45);
  const pars = fixtures.filter(f => f.kind !== 'mover' && f.kind !== 'strobe');
  rest.forEach((t, k) => spread(pars.filter((_, i) => i % rest.length === k), t));
  spread(fixtures.filter(f => f.kind === 'strobe'), rest[Math.floor(rest.length / 2)], 0.25, -0.4);   // just behind that truss's pars
  return out;
}
