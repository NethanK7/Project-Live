// Stage presets: a starting point for each kind of room, to edit in the Stage designer.
// Metres: x across (0 = centre), y up from the floor, z toward the audience (0 = middle of the deck).
export type ObjType = 'truss' | 'ring' | 'tower' | 'led' | 'screen' | 'riser' | 'steps' | 'column' | 'flat' | 'drums' | 'keys' | 'person' | 'speaker';
export type Content = 'look' | 'slides' | 'colour' | 'media' | 'off';
export type StageObj = { id: string; type: ObjType; name: string; x: number; y: number; z: number; w: number; h: number; d: number; ry: number;
  color?: string | null; content?: Content; media?: string | null };
export type Stage = { preset: string; width: number; depth: number; deck: number; floor: string; wall: string; haze: number; objects: StageObj[] };

let n = 0;
const id = () => 's' + Date.now().toString(36).slice(-4) + (n++).toString(36);
export const SIZES: Record<ObjType, [number, number, number]> = {
  truss: [8, 0.3, 0.3], ring: [4, 0.3, 4], tower: [0.3, 5, 0.3], led: [4, 2.25, 0.12], screen: [3.2, 1.8, 0.05], riser: [3, 0.4, 2], steps: [1.5, 0.6, 1],
  column: [0.6, 4, 0.6], flat: [4, 3, 0.1], drums: [1.6, 1.2, 1.4], keys: [1.4, 1, 0.6], person: [0.5, 1.75, 0.4], speaker: [0.7, 1.4, 0.6],
};
export const NAMES: Record<ObjType, string> = { truss: 'Truss', ring: 'Ring truss', tower: 'Truss tower', led: 'LED wall', screen: 'Screen', riser: 'Riser', steps: 'Steps',
  column: 'Column', flat: 'Scenic flat', drums: 'Drum kit', keys: 'Keyboard', person: 'Performer', speaker: 'Speaker' };
export function obj(type: ObjType, x: number, y: number, z: number, more: Partial<StageObj> = {}): StageObj {
  const [w, h, d] = SIZES[type];
  return { id: id(), type, name: NAMES[type], x, y, z, w, h, d, ry: 0, ...(type === 'led' || type === 'screen' ? { content: 'look' as const, media: null } : {}), color: null, ...more };
}
function band(deck: number, depth: number, people = 3, riser = true): StageObj[] {
  const back = -depth / 2 + 1.6, out: StageObj[] = [];
  if (riser) out.push(obj('riser', 0, deck, back, { w: 3, d: 2.2 }), obj('drums', 0, deck + 0.4, back));
  const xs = people === 5 ? [-3.2, -1.6, 0, 1.6, 3.2] : people === 4 ? [-3, -1, 1, 3] : [-2.6, 0, 2.6];
  xs.forEach((x, i) => out.push(obj('person', x, deck, 1.2 - (i % 2) * 0.4, { name: ['Lead vocal', 'Guitar', 'Bass', 'Keys', 'Vocals'][i] || 'Performer' })));
  return out;
}

export const PRESETS: Record<string, { title: string; hint: string; make: () => Stage }> = {
  club: { title: 'Club', hint: 'A small stage, gloss floor, one LED wall', make: () => ({ preset: 'club', width: 10, depth: 6, deck: 0.6, floor: 'gloss', wall: 'black', haze: 0.7, objects: [
    obj('truss', 0, 4.8, -1.8, { w: 10 }), obj('truss', 0, 4.8, 2.2, { w: 10 }),
    obj('led', 0, 1.6, -2.85, { w: 6, h: 3.375 }), ...band(0.6, 6, 3),
    obj('speaker', -6, 0, 3, { name: 'PA left' }), obj('speaker', 6, 0, 3, { name: 'PA right' })] }) },
  church: { title: 'Church', hint: 'Wide wood stage, curtain, two lyric screens', make: () => ({ preset: 'church', width: 14, depth: 7, deck: 0.9, floor: 'wood', wall: 'curtain', haze: 0.45, objects: [
    obj('truss', 0, 6, 3.6, { w: 14, name: 'Front truss' }), obj('truss', 0, 6, -2.2, { w: 14, name: 'Back truss' }),
    obj('screen', -8.6, 2.6, 2, { ry: 25, content: 'slides', name: 'Screen left' }), obj('screen', 8.6, 2.6, 2, { ry: -25, content: 'slides', name: 'Screen right' }),
    obj('steps', 0, 0, 4.0, { w: 3, h: 0.9, d: 1.2, name: 'Front steps' }), obj('flat', 0, 0.9, -3.3, { w: 6, h: 4, color: '#20140e', name: 'Cross wall' }),
    ...band(0.9, 7, 5), obj('keys', 3.6, 0.9, -0.6)] }) },
  arena: { title: 'Arena', hint: 'Big deck, centre LED wall and two side walls', make: () => ({ preset: 'arena', width: 20, depth: 12, deck: 1.6, floor: 'black', wall: 'black', haze: 0.8, objects: [
    obj('truss', 0, 11, 4.5, { w: 20 }), obj('truss', 0, 11, 0, { w: 20 }), obj('truss', 0, 11, -4.5, { w: 20 }),
    obj('truss', -9.8, 11, 0, { w: 9.3, ry: 90, name: 'Side truss left' }), obj('truss', 9.8, 11, 0, { w: 9.3, ry: 90, name: 'Side truss right' }),
    obj('led', 0, 3.4, -5.8, { w: 14, h: 7.875, name: 'Centre LED wall' }), obj('led', -12.4, 3, 3, { w: 4, h: 7, ry: 15, name: 'Side wall left' }), obj('led', 12.4, 3, 3, { w: 4, h: 7, ry: -15, name: 'Side wall right' }),
    ...band(1.6, 12, 4), obj('speaker', -11, 7.5, 5.5, { h: 5, name: 'Line array left' }), obj('speaker', 11, 7.5, 5.5, { h: 5, name: 'Line array right' })] }) },
  theatre: { title: 'Theatre', hint: 'Deep wood stage, house curtain, front-of-house truss', make: () => ({ preset: 'theatre', width: 12, depth: 9, deck: 1, floor: 'wood', wall: 'curtain', haze: 0.35, objects: [
    obj('truss', 0, 7.5, 6, { w: 14, name: 'FOH truss' }), obj('truss', 0, 7, 0, { w: 12, name: 'Mid truss' }), obj('truss', 0, 7, -3.5, { w: 12, name: 'Back truss' }),
    ...band(1, 9, 3, false)] }) },
  festival: { title: 'Festival', hint: 'A roof, a full LED back wall, big PA', make: () => ({ preset: 'festival', width: 18, depth: 12, deck: 2, floor: 'gloss', wall: 'led', haze: 0.9, objects: [
    obj('truss', 0, 12, 5.5, { w: 19 }), obj('truss', 0, 12, 1.8, { w: 19 }), obj('truss', 0, 12, -1.8, { w: 19 }), obj('truss', 0, 12, -5.5, { w: 19 }),
    obj('tower', -9.6, 0, 5.5, { h: 12 }), obj('tower', 9.6, 0, 5.5, { h: 12 }), obj('tower', -9.6, 0, -5.5, { h: 12 }), obj('tower', 9.6, 0, -5.5, { h: 12 }),
    obj('ring', 0, 9, 0, { w: 7, d: 7, name: 'Centre ring' }),
    ...band(2, 12, 4), obj('speaker', -11.5, 0, 6, { h: 3, w: 1.4, name: 'PA stack left' }), obj('speaker', 11.5, 0, 6, { h: 3, w: 1.4, name: 'PA stack right' })] }) },
};

/** Where each fixture should hang: movers spread on the front truss, pars on the others, strobes in the middle. */
export function hang(stage: Stage, fixtures: { id: number; kind: string }[]): Map<number, [number, number, number]> {
  const trusses = stage.objects.filter(o => o.type === 'truss' && Math.abs(o.ry % 180) < 1).sort((a, b) => b.z - a.z);
  const out = new Map<number, [number, number, number]>();
  if (!trusses.length) return out;
  const front = trusses[0], rest = trusses.length > 1 ? trusses.slice(1) : trusses;
  const spread = (list: { id: number }[], t: StageObj, drop = 0.35, dz = 0) =>
    list.forEach((f, i) => out.set(f.id, [t.x - t.w / 2 + t.w * (i + 1) / (list.length + 1), t.y - drop, t.z + dz]));
  spread(fixtures.filter(f => f.kind === 'mover'), front, 0.45);
  const pars = fixtures.filter(f => f.kind !== 'mover' && f.kind !== 'strobe');
  rest.forEach((t, k) => spread(pars.filter((_, i) => i % rest.length === k), t));
  const strobes = fixtures.filter(f => f.kind === 'strobe');
  spread(strobes, rest[Math.floor(rest.length / 2)], 0.25, -0.4);   // just behind that truss's pars
  return out;
}
