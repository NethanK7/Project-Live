<!-- The stage in 3D, 60 frames a second. Drag to orbit, scroll to zoom, double-click to reset the view.
     mode="show":    click a fixture to select it for the programmer (Shift adds)
     mode="design":  click anything to select it; move or turn it with the gizmo (the Stage designer)
     mode="preview": look only -->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { G, kindOf, live, profiles, selectFixtures, ui } from '../store.svelte';
  import type { Stage } from '../stage3d/presets';
  import { Rig3D, type Live, type LedFeed, type Moved, type Picked } from '../stage3d/rig3d';

  let { mode = 'show', camera = null, onmove = () => {}, ondrop = () => {}, oncontext = () => {}, house = null }: {
    mode?: 'show' | 'design' | 'preview'; camera?: string | null; onmove?: (m: Moved[]) => void;
    oncontext?: (p: Picked, x: number, y: number) => void;               // right-click in the designer
    ondrop?: (what: string, at: [number, number, number]) => void;     // something dragged in from the library, and where it landed
    house?: number | null;                                               // a fixed room-light level; else the operator's Room lights
  } = $props();
  export function focus() { rig?.focus(ui.design); }
  let canvas: HTMLCanvasElement, box: HTMLDivElement;
  let rig: Rig3D | null = null, raf = 0, last = 0;
  let hover = $state<{ x: number; y: number; name: string } | null>(null);
  let failed = $state('');

  const stage = $derived(G().stage as unknown as Stage);
  const fixtures = $derived(G().fixtures.map(f => ({ id: f.id, name: f.name, x: f.x, y: f.y, kind: kindOf(f), model: profiles()[f.profile]?.model || kindOf(f), label: `${f.id} · ${f.universe}.${f.address}`, pos: (f as any).pos ?? null, rot: (f as any).rot ?? null })));
  const rigKey = $derived(JSON.stringify(fixtures));
  // read the state first: an effect only re-runs for what it read, and `rig` is not reactive
  $effect(() => { const st = $state.snapshot(stage); rig?.setStage(st); });
  $effect(() => { rigKey; const f = fixtures; rig?.setRig(f); });
  $effect(() => { const q = ui.quality; rig?.setQuality(q); });
  $effect(() => { const sel = new Set(ui.sel); if (mode === 'show') rig?.showSelection(sel); });
  $effect(() => { const cam = camera ?? ui.camera; rig?.view(cam); });
  $effect(() => { const list = [ui.design, ...ui.more], g = ui.gizmo; if (mode === 'design') rig?.selectMany(list, g === 'select' ? false : g); });
  $effect(() => { const on = ui.labels && mode !== 'preview'; rig?.setLabels(on); });
  $effect(() => { const v = house ?? ui.room; rig?.setHouse(v); });
  $effect(() => { const on = ui.fly; rig?.setFly(on); if (!on) rig?.keys.clear(); });
  $effect(() => { const on = mode === 'design' && ui.grid, st = stage; void st; rig?.setGrid(on); });
  $effect(() => { const m = live.L.media as { id: string; kind: string }[] | undefined; if (rig && m) rig.mediaKinds = Object.fromEntries(m.map(x => [x.id, x.kind])); });

  function target(_id: number, k: number): Live {
    const L = live.lights, g = G();
    const c = L.rgb?.[k] || g.rgb?.[k] || [0, 0, 0], m = Math.max(c[0], c[1], c[2]);
    const p = L.pos?.[k] || [0.5, 0.5, 0.5];
    return { r: m ? c[0] / m : 0, g: m ? c[1] / m : 0, b: m ? c[2] / m : 0, o: m / 255, pan: p[0], tilt: p[1], zoom: p[2] ?? 0.5 };
  }
  function feed(): LedFeed {                // what the LED walls show: the rig's colours across the stage, the beat, the lyric on air
    const L = live.lights, g = G(), rgb: number[][] = L.rgb || g.rgb || [];
    const lit = g.fixtures.map((f, k) => ({ x: (f as any).pos?.[0] ?? f.x, c: rgb[k] || [0, 0, 0] })).filter(q => Math.max(...q.c) > 8).sort((a, b) => a.x - b.x);
    return { colors: lit.map(q => q.c as [number, number, number]), beat: L.beat ?? 0, text: live.S.output?.text || '', title: live.S.output?.title || '' };
  }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (!rig || !box.offsetParent || document.hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    rig.frame(dt, now / 1000, target, feed);
  }

  onMount(() => {
    try { rig = new Rig3D(canvas); } catch (e) { failed = String(e); return; }
    rig.onMove = m => onmove(m);
    rig.setQuality(ui.quality);
    rig.setStage($state.snapshot(stage)); rig.setRig(fixtures);
    rig.view(camera ?? ui.camera, true);
    rig.setHouse(house ?? ui.room);
    rig.mediaKinds = Object.fromEntries(((live.L.media || []) as { id: string; kind: string }[]).map(x => [x.id, x.kind]));
    if (mode === 'design') { rig.selectMany([ui.design, ...ui.more], ui.gizmo === 'select' ? false : ui.gizmo); rig.setGrid(ui.grid); }
    rig.setLabels(ui.labels && mode !== 'preview');
    const ro = new ResizeObserver(() => rig?.resize(box.clientWidth, box.clientHeight));
    ro.observe(box);
    last = performance.now(); raf = requestAnimationFrame(frame);
    return () => ro.disconnect();
  });
  onDestroy(() => { cancelAnimationFrame(raf); rig?.dispose(); rig = null; });

  // the free camera: drag (any button) to look, WASD / arrows to move, E or Space up, Q or C down, Shift faster
  let looking: { x: number; y: number } | null = null;
  function flyKey(e: KeyboardEvent, on: boolean) {
    if (!ui.fly || !rig || (e.target as HTMLElement).closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', 'c', ' ', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      e.preventDefault(); e.stopPropagation(); if (on) rig.keys.add(k); else rig.keys.delete(k);
    }
    if (on && k === 'escape') ui.fly = false;
  }

  let down: { x: number; y: number } | null = null;
  let rect = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);     // box selection (Select tool)
  const local = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function pointerdown(e: PointerEvent) {
    if (ui.fly) { looking = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); return; }
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY };
    if (mode === 'design' && ui.gizmo === 'select' && rig && !rig.pick(e.clientX, e.clientY)) {
      const [x, y] = local(e); rect = { x0: x, y0: y, x1: x, y1: y }; rig.controls.enabled = false; canvas.setPointerCapture(e.pointerId);
    }
  }
  function pointermove(e: PointerEvent) {
    if (ui.fly) { if (looking && rig) { rig.look(e.clientX - looking.x, e.clientY - looking.y); looking = { x: e.clientX, y: e.clientY }; } return; }
    if (rect) { const [x, y] = local(e); rect = { ...rect, x1: x, y1: y }; return; }
    if (!rig || down || mode === 'preview') return;
    const p = rig.pick(e.clientX, e.clientY), s = p && rig.screen(p);
    const name = !p ? '' : p.kind === 'fixture' ? G().fixtures.find(f => f.id === p.id)?.name || '' : stage.objects.find(o => o.id === p.id)?.name || '';
    hover = s && name ? { ...s, name } : null;
    canvas.style.cursor = p && (mode === 'design' || p.kind === 'fixture') ? 'pointer' : '';
  }
  function pointerup(e: PointerEvent) {
    if (ui.fly) { looking = null; return; }
    if (rect && rig) {
      const r = rect, found = rig.inRect(r.x0, r.y0, r.x1, r.y1), add = e.shiftKey ? [ui.design, ...ui.more].filter((p): p is NonNullable<typeof p> => !!p) : [];
      rect = null; down = null; rig.controls.enabled = !ui.fly;
      if (Math.abs(r.x1 - r.x0) + Math.abs(r.y1 - r.y0) > 6) { const all = [...add, ...found.filter(f => !add.some(a => a.kind === f.kind && a.id === f.id))]; ui.design = all[0] ?? null; ui.more = all.slice(1); }
      else if (!e.shiftKey) { ui.design = null; ui.more = []; }
      return;
    }
    if (!rig || !down) return;
    const moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 4; down = null;
    if (moved || rig.dragging || mode === 'preview') return;                // that was an orbit or a gizmo drag
    const p: Picked = rig.pick(e.clientX, e.clientY);
    if (mode === 'design') {
      if (!(e.shiftKey || e.metaKey) || !p) { ui.design = p; ui.more = []; return; }
      const all = [ui.design, ...ui.more].filter((q): q is NonNullable<typeof q> => !!q), i = all.findIndex(q => q.kind === p.kind && q.id === p.id);
      if (i >= 0) all.splice(i, 1); else all.push(p);                     // Shift-click adds or removes
      ui.design = all[0] ?? null; ui.more = all.slice(1); return;
    }
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    if (!p || p.kind !== 'fixture') { if (!add && ui.sel.length) selectFixtures([]); return; }
    const id = Number(p.id), next = new Set(add ? ui.sel : []);
    if (add && ui.sel.includes(id)) next.delete(id); else next.add(id);
    selectFixtures([...next]);
  }
</script>

<svelte:window onkeydown={e => flyKey(e, true)} onkeyup={e => flyKey(e, false)} onpointerup={() => { down = null; looking = null; }} onblur={() => { rig?.keys.clear(); down = null; looking = null; }} />
<div class="stage3d" bind:this={box}>
  <canvas bind:this={canvas} ondragover={e => { if (mode === 'design') { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } }}
    ondrop={e => { if (mode !== 'design' || !rig) return; e.preventDefault(); const what = e.dataTransfer?.getData('text/x-stage'), at = rig.floorPoint(e.clientX, e.clientY); if (what && at) ondrop(what, at); }}
    oncontextmenu={e => { if (mode !== 'design' || !rig || ui.fly) return; e.preventDefault(); const p = rig.pick(e.clientX, e.clientY), [x, y] = local(e);
      if (p && ![ui.design, ...ui.more].some(q => q && q.kind === p.kind && q.id === p.id)) { ui.design = p; ui.more = []; } oncontext(p, x, y); }}
    onpointerdown={pointerdown} onpointermove={pointermove} onpointerup={pointerup} onpointercancel={() => { down = null; looking = null; }}
    onpointerleave={() => (hover = null)} ondblclick={() => rig?.view(camera ?? ui.camera)} aria-label="The stage in 3D: drag to look around, click to select"></canvas>
  {#if rect}<i class="marquee" style="left:{Math.min(rect.x0, rect.x1)}px;top:{Math.min(rect.y0, rect.y1)}px;width:{Math.abs(rect.x1 - rect.x0)}px;height:{Math.abs(rect.y1 - rect.y0)}px"></i>{/if}
  {#if hover}<span class="pf-tag" style="left:{hover.x}px;top:{hover.y}px">{hover.name}</span>{/if}
  {#if failed}<p class="fail">3D view unavailable: {failed}</p>{/if}
  {#if ui.fly}<p class="flyhelp"><b>Free camera</b> · drag to look · <kbd>W A S D</kbd> move · <kbd>E</kbd>/<kbd>Q</kbd> up / down · <kbd>Shift</kbd> faster · <kbd>Esc</kbd> done</p>{/if}
</div>

<style>
  .stage3d { position: absolute; inset: 0; background: #020203; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  .pf-tag { position: absolute; transform: translate(-50%, -160%); padding: 2px 8px; border-radius: 20px; font-size: 11px; pointer-events: none;
    background: rgba(0,0,0,.72); box-shadow: inset 0 0 0 1px var(--line-3); backdrop-filter: blur(8px); white-space: nowrap; }
  .marquee { position: absolute; border: 1px solid var(--accent); background: rgba(10,132,255,.12); pointer-events: none; }
  .stage3d :global(.lamp-labels) { position: absolute; inset: 0; pointer-events: none; }
  .stage3d :global(.lamp-label) { padding: 1px 6px; border-radius: 10px; font: 500 10px var(--mono); color: #fff; white-space: nowrap;
    background: rgba(0,0,0,.66); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); transform: translateY(-50%); }
  .flyhelp { position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); margin: 0; padding: 7px 14px; border-radius: 20px; font-size: 12px; color: var(--text-2);
    background: rgba(10,10,12,.78); backdrop-filter: blur(12px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); pointer-events: none; white-space: nowrap; }
  .flyhelp b { color: var(--text); }
  .flyhelp kbd { font: 600 10.5px var(--mono); padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.1); color: var(--text); }
  .fail { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); color: var(--text-2); margin: 0; }
</style>
