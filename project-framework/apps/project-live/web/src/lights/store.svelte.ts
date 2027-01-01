// Lights, window side: the engine (typed by the contract) and what the operator has picked on this computer.
import { engine } from '@project-framework/ui';
import { app } from '/framework/core.js';
import { prefs } from '/framework/kit.js';
import type { Commands, State } from '../../../contract/types';

export type G = State['lighting'] & { timeline: Timeline | null; tl_songs: Record<string, { analysed: boolean; clips: number; audio: boolean }> };
export type Clip = { id: string; start: number; end: number; kind: 'look' | 'hit'; colors: string[]; level: number; from?: number | null; fx?: string | null; rate?: number };
export type Lane = { id: string; name: string; role: 'front' | 'wash' | 'floor' | 'movers' | 'strobe'; group: string | null; fixtures?: number[]; generated?: boolean; clips: Clip[] };
export type Section = { start: number; end: number; kind: string; name?: string; energy: number };
export type Analysis = { bpm: number; duration: number; beats: number[]; downbeats: number[]; sections: Section[]; wave: number[]; energy: number[];
  stems?: Record<string, { level: number[]; hits: number[] }> };
export type Timeline = { song: string; vibe?: string; parsed?: { palette: string[]; understood: string[]; plan?: [string, number, string][]; advice?: [string, string | null][] }; analysis: Analysis; lanes: Lane[] };

export const live = engine<State, Commands>();
export const send = live.send;
export const G = () => live.S.lighting as unknown as G;

export const STEMS: Record<string, [string, string]> = { kick: ['Kick', '#ff375f'], snare: ['Snare', '#ffd60a'], hats: ['Hats', '#64d2ff'],
  bass: ['Bass', '#bf5af2'], guitar: ['Guitar · keys', '#ff9f0a'], vocals: ['Vocals', '#30d158'] };
export const SECTION: Record<string, [string, string]> = { intro: ['Intro', '#3a4a7a'], verse: ['Verse', '#1e56ff'], build: ['Build', '#ff9f0a'],
  drop: ['Drop', '#ff375f'], breakdown: ['Breakdown', '#7a2cff'], outro: ['Outro', '#3a4a7a'] };
export const ACTION: Record<string, string> = { pump: 'Pump (dip and punch)', flash: 'Flash', sparkle: 'Sparkle', breathe: 'Breathe with its level', step: 'Move the colours along' };
export const VIBES: [string, string][] = [
  ['Ambience', 'Calm and dreamy, soft blues and purples, slow gentle movement'],
  ['Party', 'Party energy: bright colours, hit hard on every drop, fast movement'],
  ['Worship', 'Worship: warm purples and blues, build slowly, big on the chorus'],
  ['Rock', 'Rock: red and amber, aggressive hits on the drums, strobe on the drop'],
  ['Club', 'Club: deep purple and cyan, pump with the kick, strobe the drop'],
  ['Intimate', 'Intimate and warm, amber only, barely moving'],
  ['Sunset', 'Sunset colours, warm and moody, build slowly then hit hard on the drop'],
];
export const DEFAULT_VIBE = 'Warm and moody — build slowly, then hit hard on the drop';

// what the operator picked (kept on this computer)
export const ui = $state({
  tab: prefs.get<'show' | 'stage' | 'setup' | 'console'>('lights.tab2', 'show'),
  view: prefs.get<'arrangement' | 'session'>('lights.view', 'arrangement'),
  step: prefs.get<string>('lights.step', 'rig'),
  song: null as string | null,
  sel: prefs.get<number[]>('lights.sel', []),
  clip: null as { lane: string; clip?: string } | null,
  stem: null as string | null,
  zoom: prefs.get<number>('lights.zoom', 14),       // pixels per second
  snap: true,
  vibe: '',
  camera: prefs.get<string>('lights.camera', 'front'),
  quality: prefs.get<'high' | 'medium' | 'low'>('lights.quality', 'high'),
  design: null as { kind: 'fixture' | 'object'; id: string | number } | null,     // what is selected in the Stage designer
  gizmo: prefs.get<'select' | 'translate' | 'rotate' | 'scale'>('lights.gizmo', 'translate'),
  room: prefs.get<number>('lights.room', 0.35),       // the room's lights: 0 dark (the show alone) .. 1 everything lit up
  fly: false,
  snapTruss: prefs.get<boolean>('lights.snapTruss', true),
  more: [] as { kind: 'fixture' | 'object'; id: string | number }[],   // also selected (Shift-click, box select)
  labels: prefs.get<boolean>('lights.labels', false),   // fixtures moved near a truss clip onto it
  autoOpen: {} as Record<string, boolean>,            // lanes showing their automation
  autoParam: {} as Record<string, string>,           // which curve each lane shows                                          // the free camera (WASD + drag to look)
  grid: prefs.get<boolean>('lights.grid', true),
  look: prefs.get<'3d' | 'plan' | 'both'>('lights.look', '3d'),   // the stage in 3D, from above (2D plan), or both side by side
});
$effect.root(() => {
  $effect(() => prefs.set('lights.tab2', ui.tab));
  $effect(() => prefs.set('lights.view', ui.view));
  $effect(() => prefs.set('lights.step', ui.step));
  $effect(() => prefs.set('lights.sel', ui.sel));
  $effect(() => prefs.set('lights.zoom', ui.zoom));
  $effect(() => prefs.set('lights.camera', ui.camera));
  $effect(() => prefs.set('lights.quality', ui.quality));
  $effect(() => prefs.set('lights.gizmo', ui.gizmo));
  $effect(() => prefs.set('lights.room', ui.room));
  $effect(() => prefs.set('lights.grid', ui.grid));
  $effect(() => prefs.set('lights.snapTruss', ui.snapTruss));
  $effect(() => prefs.set('lights.labels', ui.labels));
  $effect(() => prefs.set('lights.look', ui.look));
});

export const profiles = () => { const g = G(); return Object.fromEntries([...g.builtin, ...(g.profiles as any[])].map(p => [p.id, p])) as Record<string, any>; };
export const kindOf = (f: { profile: string }) => profiles()[f.profile]?.kind || 'par';
export const footprint = (f: { profile: string }) => profiles()[f.profile]?.channels.length || 0;
export const groupName = (id: string | null) => G().groups.find(x => x.id === id)?.name || 'All fixtures';

export function selectFixtures(ids: number[]) { ui.sel = ids; ui.clip = null; ui.stem = null; }

// Turn every light off at once (stage blackout + 3D room lights to 0), and restore the previous room level on toggle back.
let lastRoom = prefs.get<number>('lights.room', 0.35) || 0.35;
export const isAllOff = () => Boolean(G().blackout) && ui.room <= 0.001;
export function toggleAllOff() {
  if (isAllOff()) {
    ui.room = lastRoom > 0.001 ? lastRoom : 0.35;
    send('light_set', { key: 'blackout', value: false });
  } else {
    if (ui.room > 0.001) lastRoom = ui.room;
    ui.room = 0;
    send('light_set', { key: 'blackout', value: true });
  }
}

export function openSong(id: string | null) {
  ui.song = id; ui.clip = null; ui.vibe = '';
  if (id) send('light_tl_open', { song: id });
}
export function timeline(): Timeline | null {
  const t = G().timeline;
  return t && t.song === ui.song ? t : null;
}
// songs in the active playlist's order, then the rest
export function songs(): { id: string; title: string }[] {
  const L = live.L;
  const order: string[] = (app.playlist()?.items || []).filter((i: any) => i.type === 'song').map((i: any) => i.id);
  const byId = new Map(L.songs.map((s: any) => [s.id, s]));
  return [...order.map(id => byId.get(id)).filter(Boolean), ...L.songs.filter((s: any) => !order.includes(s.id))] as any;
}

export type Rule = { on: boolean; action: string; amount: number; group: string | null; color: string };
export const react = (p: string) => (G().react as unknown as Record<string, Rule>)[p];
export const cueName = (l: { cues: { name: string }[] }, i: number | null | undefined) => (i == null ? '—' : l.cues[i]?.name ?? '—');
export const SWATCHES: [string, string][] = [['#ff0000', 'Red'], ['#ff5a00', 'Orange'], ['#ffb000', 'Amber'], ['#ffee00', 'Yellow'], ['#00ff40', 'Green'], ['#00ffd0', 'Cyan'],
  ['#0040ff', 'Blue'], ['#5a00ff', 'Congo'], ['#c000ff', 'Purple'], ['#ff00a0', 'Magenta'], ['#ffd8a8', 'Warm white'], ['#ffffff', 'White']];

/** What fixture k shows right now, from the engine's fast message: colour (0..1, brightest channel = 1),
 *  output o (0..1), pan, tilt and zoom. The 3D view and the 2D plan both draw from this. */
export function lamp(k: number) {
  const L = live.lights, g = G();
  const c = L.rgb?.[k] || g.rgb?.[k] || [0, 0, 0], m = Math.max(c[0], c[1], c[2]);
  const p = L.pos?.[k] || [0.5, 0.5, 0.5];
  return { r: m ? c[0] / m : 0, g: m ? c[1] / m : 0, b: m ? c[2] / m : 0, o: m / 255, pan: p[0], tilt: p[1], zoom: p[2] ?? 0.5 };
}

/** Open the place a pre-show check says to fix it: a Setup step, the Stage tab or the Console. */
export function fixAt(where: string) {
  if (where === 'stage' || where === 'console') ui.tab = where;
  else { ui.tab = 'setup'; ui.step = where; }
}
