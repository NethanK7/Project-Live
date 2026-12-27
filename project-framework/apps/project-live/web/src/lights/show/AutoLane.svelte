<!-- An automation lane under a timeline lane, as in Ableton Live: one curve per parameter.
     Edit: click to add a breakpoint, drag it (snaps to beats), double-click to delete,
           Alt-drag a segment to bend it, right-click a point to hold it until the next one.
     Draw: drag to paint the curve on the beat grid.  Shapes fill the section under the playhead. -->
<script lang="ts">
  import { Segmented, Select } from '@project-framework/ui';
  import { G, send, ui, type Analysis, type Lane } from '../store.svelte';

  let { lane, song, a, W, zoom, head }: { lane: Lane & { auto?: Record<string, Pt[]> }; song: string; a: Analysis; W: number; zoom: number; head: number } = $props();
  type Pt = [number, number, number | 'hold'];
  const H = 84, PAD = 6;
  const SHAPES: [string, string, string][] = [['up', '↗', 'Ramp up over the section'], ['down', '↘', 'Ramp down over the section'], ['sine', '∿', 'Sine, one per bar'],
    ['square', '⊓', 'Square, one per bar'], ['saw', '⩘', 'Saw, one per bar']];
  const DEFAULT: Record<string, number> = { dim: 1, hue: 0, sat: 1, pan: 0.5, tilt: 0.5, zoom: 0.5, speed: 0.5 };
  const LABEL = $derived((G() as any).auto_params as Record<string, string>);
  const param = $derived(ui.autoParam[lane.id] || 'dim');
  let local = $state<Pt[] | null>(null);                  // the curve while it is being dragged or drawn
  const pts = $derived(local ?? ((lane.auto?.[param] || []) as Pt[]));
  let tool = $state<'edit' | 'draw'>('edit');
  let svg = $state<SVGSVGElement>();

  const X = (t: number) => t * zoom, Y = (v: number) => PAD + (1 - v) * (H - 2 * PAD);
  const T = (x: number) => Math.max(0, Math.min(a.duration, x / zoom)), V = (y: number) => Math.max(0, Math.min(1, 1 - (y - PAD) / (H - 2 * PAD)));
  function snap(t: number) {
    if (!ui.snap || !a.beats?.length) return t;
    let best = a.beats[0];
    for (const b of a.beats) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
    return Math.abs(best - t) * zoom < 10 ? best : t;
  }
  const shape = (x: number, bend: number | 'hold') => bend === 'hold' ? 0 : bend ? x ** (2 ** (-bend * 2.5)) : x;   // as the engine reads it
  const path = $derived.by(() => {
    if (!pts.length) return `M0 ${Y(DEFAULT[param])} H${W}`;
    let d = `M0 ${Y(pts[0][1])} L${X(pts[0][0])} ${Y(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const [t0, v0, b] = pts[i], [t1, v1] = pts[i + 1];
      if (b === 'hold') { d += ` H${X(t1)} V${Y(v1)}`; continue; }
      for (let k = 1; k <= 16; k++) { const x = k / 16; d += ` L${X(t0 + (t1 - t0) * x)} ${Y(v0 + (v1 - v0) * shape(x, b))}`; }
    }
    return d + ` H${W}`;
  });
  const save = (p: Pt[]) => send('light_tl_auto', { song, lane: lane.id, param, points: p });
  const sorted = (p: Pt[]) => [...p].sort((x, y) => x[0] - y[0]);
  const at = (e: PointerEvent) => { const r = svg!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  let drag: { i: number; mode: 'move' | 'bend'; y0: number; b0: number } | null = null;
  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault(); svg!.setPointerCapture(e.pointerId);
    const [x, y] = at(e), p: Pt[] = pts.map(q => [...q] as Pt);
    if (tool === 'draw') { local = p; paint(x, y); drag = { i: -1, mode: 'move', y0: y, b0: 0 }; return; }
    const hit = p.findIndex(q => Math.abs(X(q[0]) - x) < 7 && Math.abs(Y(q[1]) - y) < 7);
    if (hit >= 0) { local = p; drag = { i: hit, mode: 'move', y0: y, b0: 0 }; return; }
    if (e.altKey) {                                         // bend the segment under the pointer
      const i = p.findLastIndex(q => X(q[0]) <= x);
      if (i >= 0 && i < p.length - 1) { local = p; drag = { i, mode: 'bend', y0: y, b0: typeof p[i][2] === 'number' ? p[i][2] as number : 0 }; }
      return;
    }
    const n: Pt = [snap(T(x)), V(y), 0];
    local = sorted([...p, n]); drag = { i: local.indexOf(n), mode: 'move', y0: y, b0: 0 };
  }
  function paint(x: number, y: number) {                    // Draw: one step per beat under the pointer
    const beats = a.beats?.length ? a.beats : Array.from({ length: Math.ceil(a.duration * 2) }, (_, k) => k / 2);
    const t = T(x), i = Math.max(0, beats.findLastIndex(b => b <= t)), t0 = beats[i], t1 = beats[i + 1] ?? a.duration;
    local = sorted([...local!.filter(q => q[0] < t0 - 1e-3 || q[0] >= t1 - 1e-3), [t0, V(y), 'hold']]);
  }
  function move(e: PointerEvent) {
    if (!drag || !local) return;
    const [x, y] = at(e);
    if (tool === 'draw') return paint(x, y);
    if (drag.mode === 'bend') { local[drag.i][2] = Math.max(-1, Math.min(1, drag.b0 + (drag.y0 - y) / 40)); return; }
    const q = local[drag.i], lo = local[drag.i - 1]?.[0] ?? 0, hi = local[drag.i + 1]?.[0] ?? a.duration;
    q[0] = Math.max(lo + 0.01, Math.min(hi - 0.01, snap(T(x)))); q[1] = V(y);
  }
  function up() { if (local) save(local); drag = null; local = null; }
  function remove(e: MouseEvent) {
    const [x, y] = [e.clientX - svg!.getBoundingClientRect().left, e.clientY - svg!.getBoundingClientRect().top];
    const i = pts.findIndex(q => Math.abs(X(q[0]) - x) < 7 && Math.abs(Y(q[1]) - y) < 7);
    if (i >= 0) save(pts.filter((_, k) => k !== i));
  }
  function hold(e: MouseEvent) {
    const [x, y] = [e.clientX - svg!.getBoundingClientRect().left, e.clientY - svg!.getBoundingClientRect().top];
    const i = pts.findIndex(q => Math.abs(X(q[0]) - x) < 7 && Math.abs(Y(q[1]) - y) < 7);
    if (i < 0) return;
    e.preventDefault();
    save(pts.map((q, k) => k === i ? [q[0], q[1], q[2] === 'hold' ? 0 : 'hold'] : q));
  }
  // Shapes, one cycle per bar, over the song section under the playhead (or the whole song)
  function fill(kind: string) {
    const sec = a.sections.find(s => s.start <= head && head < s.end) || { start: 0, end: a.duration };
    const bars = (a.downbeats || []).filter(d => d >= sec.start - 1e-3 && d < sec.end);
    const marks = bars.length ? [...bars, sec.end] : Array.from({ length: 9 }, (_, k) => sec.start + (sec.end - sec.start) * k / 8);
    const out: Pt[] = [];
    if (kind === 'up' || kind === 'down') out.push([sec.start, kind === 'up' ? 0 : 1, 0], [sec.end, kind === 'up' ? 1 : 0, 0]);
    else for (let k = 0; k < marks.length - 1; k++) {
      const t0 = marks[k], t1 = marks[k + 1], m = (t0 + t1) / 2;
      if (kind === 'square') out.push([t0, 1, 'hold'], [m, 0, 'hold']);
      if (kind === 'saw') out.push([t0, 0, 0], [t1 - 0.02, 1, 'hold']);
      if (kind === 'sine') out.push([t0, 0.5, 0.6], [t0 + (t1 - t0) / 4, 1, -0.6], [m, 0.5, 0.6], [t0 + 3 * (t1 - t0) / 4, 0, -0.6]);
    }
    save(sorted([...pts.filter(q => q[0] < sec.start || q[0] > sec.end), ...out]));
  }
</script>

<div class="auto">
  <div class="pf-side">
    <Select label="Automate" value={param} options={Object.entries(LABEL || {}).map(([k, l]) => [k, (lane.auto?.[k]?.length ? '● ' : '') + l] as [string, string])}
      onchange={v => (ui.autoParam = { ...ui.autoParam, [lane.id]: v })} />
    <Segmented size="xs" label="Tool" value={tool} options={[['edit', 'Edit'], ['draw', '✎ Draw']]} onchange={v => (tool = v)} />
    <div class="shapes" role="group" aria-label="Fill the section under the playhead with a shape">
      {#each SHAPES as [k, g, title] (k)}<button type="button" {title} aria-label={title} onclick={() => fill(k)}>{g}</button>{/each}
    </div>
    <div class="tools">{#if pts.length}<button type="button" class="clear" onclick={() => save([])}>Clear {LABEL?.[param]}</button>{:else}<span class="hint">Click to add a point</span>{/if}</div>
  </div>
  <svg bind:this={svg} width={W} height={H} class={tool} role="application" aria-label="{LABEL?.[param]} automation"
    onpointerdown={down} onpointermove={move} onpointerup={up} ondblclick={remove} oncontextmenu={hold}>
    {#each a.downbeats || [] as d, i (d)}<line x1={X(d)} x2={X(d)} y1="0" y2={H} class={['grid', { four: i % 4 === 0 }]} />{/each}
    <path d={path + ` V${H} H0 Z`} class="area" />
    <path d={path} class={['curve', { none: !pts.length }]} />
    {#each pts as q, i (i)}<circle cx={X(q[0])} cy={Y(q[1])} r="4.5" class={{ hold: q[2] === 'hold' }}><title>{Math.round(q[1] * 100)}% at {q[0].toFixed(2)} s</title></circle>{/each}
  </svg>
</div>

<style>
  .auto { display: flex; border-bottom: 1px solid var(--line); background: #0d0d10; }
  .pf-side { position: sticky; left: 0; z-index: 3; width: 150px; flex: none; display: grid; gap: 4px; padding: 6px 8px; background: var(--surface); border-right: 1px solid var(--line); align-content: start; }
  .tools { display: flex; gap: 4px; align-items: center; }
  .shapes { display: flex; gap: 2px; }
  .shapes button { flex: 1; height: 22px; border: 0; border-radius: 5px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); font-size: 13px; cursor: pointer; }
  .shapes button:hover { color: #ff453a; box-shadow: inset 0 0 0 1px rgba(255, 69, 58, .5); }
  .hint { color: var(--text-3); font-size: 10.5px; }
  .clear { border: 0; background: none; color: var(--text-3); font-size: 10.5px; cursor: pointer; padding: 0; }
  .clear:hover { color: var(--pgm); }
  svg { flex: none; cursor: crosshair; touch-action: none; display: block; }
  svg.draw { cursor: cell; }
  .grid { stroke: rgba(255,255,255,.04); }
  .grid.four { stroke: rgba(255,255,255,.09); }
  .area { fill: rgba(255, 59, 48, .12); }
  .curve { fill: none; stroke: #ff453a; stroke-width: 1.6; }
  .curve.none { stroke-dasharray: 4 4; stroke: rgba(255, 69, 58, .5); }
  circle { fill: #0d0d10; stroke: #ff453a; stroke-width: 1.6; cursor: grab; }
  circle.hold { fill: #ff453a; }
  circle:hover { r: 6; }
</style>
