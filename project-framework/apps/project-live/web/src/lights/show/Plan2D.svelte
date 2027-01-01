<!-- The stage from above, drawn to scale (metres): the deck, everything on it, every fixture where it
     hangs, and where its light lands. Each pool is the beam's real cone cut by the deck or the floor,
     from the same pan, tilt, zoom and colour the engine sends to the DMX (stage3d/beams.ts, shared with
     the 3D view), so both views always agree. Overlapping pools add up like light does.
     Click a fixture to select it (Shift adds); hover for its values. -->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as THREE from 'three';
  import { G, kindOf, lamp, profiles, selectFixtures, ui } from '../store.svelte';
  import { beamDir, coneAngle } from '../stage3d/beams';
  import type { Stage } from '../stage3d/presets';
  import { defaultPos, deckShapes, inside, MODEL } from '../stage3d/rig3d';

  let canvas: HTMLCanvasElement, box: HTMLDivElement;
  let raf = 0, last = 0;
  let hover = $state<{ x: number; y: number; text: string } | null>(null);

  const stage = $derived(G().stage as unknown as Stage);
  const outline = $derived(deckShapes(stage).map(sh => sh.getPoints(48)));
  const fixtures = $derived(G().fixtures.map((f, k) => {
    const kind = kindOf(f), m = profiles()[f.profile]?.model || kind;
    const model = MODEL[m] ? m : kind === 'mover' ? 'wash' : 'par';
    const pos = ((f as any).pos as number[] | null) ?? defaultPos({ x: f.x, y: f.y, model }, stage);
    return { k, id: f.id, name: f.name, kind, model, pos, rot: (f as any).rot ?? null, y: f.y, addr: `${f.universe}.${f.address}` };
  }));
  // the view: the deck plus a margin, grown to take in every fixture (a FOH truss, followspots)
  const bounds = $derived.by(() => {
    const w = stage.width / 2 + 2, d = stage.depth / 2;
    let x0 = -w, x1 = w, z0 = -d - 1.5, z1 = d + 5;
    for (const f of fixtures) { x0 = Math.min(x0, f.pos[0] - 1); x1 = Math.max(x1, f.pos[0] + 1); z0 = Math.min(z0, f.pos[2] - 1); z1 = Math.max(z1, f.pos[2] + 1); }
    return { x0, x1, z0: Math.max(-40, z0), z1: Math.min(40, z1) };
  });
  const LABELLED = new Set(['drums', 'keys', 'synth', 'piano', 'dj', 'led', 'screen']);     // the rest only with Labels on
  const onDeck = (x: number, z: number) => outline.some(pts => inside(pts, x, -z));

  const cur = new Map<number, ReturnType<typeof lamp>>();      // eased, like the 3D view
  let scale = 1, ox = 0, oy = 0;
  const X = (x: number) => ox + (x - bounds.x0) * scale, Z = (z: number) => oy + (z - bounds.z0) * scale;

  function fit() {
    const r = window.devicePixelRatio || 1, w = box.clientWidth, h = box.clientHeight;
    canvas.width = w * r; canvas.height = h * r; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const b = bounds, pad = 36;
    scale = Math.min((w - pad * 2) / (b.x1 - b.x0), (h - pad * 2 - 30) / (b.z1 - b.z0));
    ox = (w - (b.x1 - b.x0) * scale) / 2; oy = pad + 14 + (h - pad * 2 - 30 - (b.z1 - b.z0) * scale) / 2;
  }

  /** Where a ray from p along d meets the deck (if it lands on it) or the floor; null if it never comes down. */
  function land(p: THREE.Vector3, d: THREE.Vector3) {
    if (d.y > -0.02) return null;
    let t = p.y / -d.y;                                       // the floor...
    const td = (p.y - stage.deck) / -d.y;                     // ...unless it lands on the deck first
    if (p.y > stage.deck && onDeck(p.x + d.x * td, p.z + d.z * td)) t = td;
    return new THREE.Vector3(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t);
  }

  function draw(dt: number) {
    const c = canvas.getContext('2d')!, r = window.devicePixelRatio || 1;
    c.setTransform(r, 0, 0, r, 0, 0);
    c.fillStyle = '#060608'; c.fillRect(0, 0, box.clientWidth, box.clientHeight);
    // the metre grid
    c.strokeStyle = 'rgba(255,255,255,.035)'; c.lineWidth = 1;
    for (let x = Math.ceil(bounds.x0); x <= bounds.x1; x++) { c.beginPath(); c.moveTo(X(x), Z(bounds.z0)); c.lineTo(X(x), Z(bounds.z1)); c.stroke(); }
    for (let z = Math.ceil(bounds.z0); z <= bounds.z1; z++) { c.beginPath(); c.moveTo(X(bounds.x0), Z(z)); c.lineTo(X(bounds.x1), Z(z)); c.stroke(); }
    // the deck, with its edge tape
    c.fillStyle = '#15151b'; c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.2;
    for (const pts of outline) { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(X(q.x), Z(-q.y)) : c.moveTo(X(q.x), Z(-q.y)))); c.closePath(); c.fill(); c.stroke(); }
    // what stands on it
    c.font = '10px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const o of stage.objects) {
      if ((o as { hidden?: boolean }).hidden) continue;
      c.save(); c.translate(X(o.x), Z(o.z)); c.rotate(-o.ry * Math.PI / 180);
      const w = o.w * scale, d = Math.max(2, o.d * scale);
      if (o.type === 'ring') { c.strokeStyle = '#7a7a84'; c.lineWidth = Math.max(2, 0.3 * scale); c.beginPath(); c.arc(0, 0, w / 2, 0, Math.PI * 2); c.stroke(); }
      else if (o.type === 'truss' || o.type === 'tower') { c.fillStyle = '#5c5c66'; c.fillRect(-w / 2, -d / 2, w, d); }
      else if (o.type === 'led' || o.type === 'screen') { c.fillStyle = '#2a6cff'; c.fillRect(-w / 2, -Math.max(2, d) / 2, w, Math.max(2, d)); }
      else if (o.type === 'riser' || o.type === 'steps') { c.fillStyle = '#1f1f27'; c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 1; c.fillRect(-w / 2, -d / 2, w, d); c.strokeRect(-w / 2, -d / 2, w, d); }
      else { c.fillStyle = 'rgba(255,255,255,.07)'; c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.fillRect(-w / 2, -d / 2, w, d); c.strokeRect(-w / 2, -d / 2, w, d); }
      c.restore();
      if (ui.labels || LABELLED.has(o.type)) { c.fillStyle = 'rgba(255,255,255,.5)'; c.fillText(o.name, X(o.x), Z(o.z) + Math.max(8, o.d * scale / 2 + 7)); }
    }
    // the light: pools where the cones land, and the beams through the haze above them
    const a = 1 - Math.exp(-dt / 0.06);
    c.globalCompositeOperation = 'lighter';
    const P = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), ray = new THREE.Vector3();
    for (const f of fixtures) {
      const to = lamp(f.k), l = cur.get(f.id) ?? { ...to };
      for (const key of ['r', 'g', 'b', 'o', 'pan', 'tilt', 'zoom'] as const) l[key] += (to[key] - l[key]) * a;
      cur.set(f.id, l);
      const M = MODEL[f.model];
      if (l.o < 0.01 || !M || M.angle <= 0) continue;
      const col = `${l.r * 255 | 0},${l.g * 255 | 0},${l.b * 255 | 0}`;
      P.fromArray(f.pos);
      const d = beamDir(f.rot, f.kind === 'mover', f.model, f, l.pan, l.tilt), half = coneAngle(M.angle, f.kind === 'mover', l.zoom);
      const hit = land(P, d);
      if (!hit) {                                             // up into the air: a beam in the haze, seen from above
        const len = Math.min(18, 8 * Math.hypot(d.x, d.z) + 2), g = c.createLinearGradient(X(P.x), Z(P.z), X(P.x + d.x * len), Z(P.z + d.z * len));
        g.addColorStop(0, `rgba(${col},${0.7 * l.o})`); g.addColorStop(1, `rgba(${col},0)`);
        c.strokeStyle = g; c.lineWidth = Math.max(1.5, Math.tan(half) * len * scale * 0.6); c.beginPath(); c.moveTo(X(P.x), Z(P.z)); c.lineTo(X(P.x + d.x * len), Z(P.z + d.z * len)); c.stroke();
        continue;
      }
      u.set(0, 1, 0).cross(d); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); v.copy(d).cross(u).normalize();
      const pts: [number, number][] = [];
      for (let i = 0; i < 40; i++) {                          // the cone's edge, cut by the surface it lands on
        const t = i / 40 * Math.PI * 2;
        ray.copy(d).multiplyScalar(Math.cos(half)).addScaledVector(u, Math.cos(t) * Math.sin(half)).addScaledVector(v, Math.sin(t) * Math.sin(half));
        const q = ray.y < -0.02 ? (hit.y - P.y) / ray.y : 30;
        pts.push([X(P.x + ray.x * Math.min(30, q)), Z(P.z + ray.z * Math.min(30, q))]);
      }
      const dist = P.distanceTo(hit), rad = Math.max(4, Math.tan(half) * dist * scale);
      const lux = Math.min(0.95, l.o * (M.light / 380) * Math.min(1.6, 36 / (dist * dist)));     // brighter up close: falls off with distance²
      const g = c.createRadialGradient(X(hit.x), Z(hit.z), 0, X(hit.x), Z(hit.z), rad * 1.6);
      g.addColorStop(0, `rgba(${col},${lux})`); g.addColorStop(0.6, `rgba(${col},${lux * 0.7})`); g.addColorStop(1, `rgba(${col},${lux * 0.15})`);
      c.fillStyle = g; c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z))); c.closePath(); c.fill();
      const lg = c.createLinearGradient(X(P.x), Z(P.z), X(hit.x), Z(hit.z));            // the beam's line from the lens to the pool
      lg.addColorStop(0, `rgba(${col},${0.55 * l.o})`); lg.addColorStop(1, `rgba(${col},${0.08 * l.o})`);
      c.strokeStyle = lg; c.lineWidth = 1.2; c.beginPath(); c.moveTo(X(P.x), Z(P.z)); c.lineTo(X(hit.x), Z(hit.z)); c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
    // the fixtures themselves, lit in the colour they show
    const sel = new Set(ui.sel);
    for (const f of fixtures) {
      const l = cur.get(f.id), x = X(f.pos[0]), z = Z(f.pos[2]), s = Math.max(5, 0.32 * scale);
      c.fillStyle = l && l.o > 0.01 ? `rgb(${(l.r * l.o * 255) | 0},${(l.g * l.o * 255) | 0},${(l.b * l.o * 255) | 0})` : '#1c1c22';
      c.strokeStyle = sel.has(f.id) ? '#0a84ff' : 'rgba(255,255,255,.55)'; c.lineWidth = sel.has(f.id) ? 2.2 : 1;
      c.beginPath();
      if (f.kind === 'mover') c.arc(x, z, s / 2, 0, Math.PI * 2);
      else if (f.model === 'bar' || f.model === 'sunstrip' || f.model === 'strobe' || f.model === 'blinder') c.rect(x - s, z - s / 4, s * 2, s / 2);
      else c.rect(x - s / 2.6, z - s / 2.6, s / 1.3, s / 1.3);
      c.fill(); c.stroke();
      if (ui.labels) { c.fillStyle = 'rgba(255,255,255,.7)'; c.fillText(String(f.id), x, z - s / 2 - 7); }
    }
    // orientation
    c.fillStyle = 'rgba(255,255,255,.4)'; c.font = '11px system-ui';
    c.fillText('Upstage', X(0), Z(bounds.z0) - 12); c.fillText('Audience', X(0), Z(bounds.z1) + 12);
    c.textAlign = 'left'; c.fillRect(14, box.clientHeight - 18, scale, 2); c.fillText('1 m', 18 + scale, box.clientHeight - 17);
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (!box?.offsetParent || document.hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    draw(dt);
  }
  function near(e: PointerEvent) {
    const rc = canvas.getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top;
    let best: (typeof fixtures)[number] | null = null, bd = Math.max(10, 0.4 * scale);
    for (const f of fixtures) { const dd = Math.hypot(X(f.pos[0]) - x, Z(f.pos[2]) - y); if (dd < bd) { bd = dd; best = f; } }
    return { f: best, x, y };
  }
  function move(e: PointerEvent) {
    const { f, x, y } = near(e), l = f && cur.get(f.id);
    hover = f ? { x, y, text: `${f.name} · ${f.addr} · ${Math.round((l?.o ?? 0) * 100)}%${f.kind === 'mover' ? ` · pan ${Math.round(((l?.pan ?? 0.5) - 0.5) * 540)}° tilt ${Math.round(((l?.tilt ?? 0.5) - 0.5) * 270)}°` : ''}` } : null;
  }
  function click(e: PointerEvent) {
    const { f } = near(e);
    if (!f) { if (!e.shiftKey) selectFixtures([]); return; }
    selectFixtures(e.shiftKey ? (ui.sel.includes(f.id) ? ui.sel.filter(i => i !== f.id) : [...ui.sel, f.id]) : [f.id]);
  }
  $effect(() => { bounds; if (box) fit(); });
  onMount(() => {
    const ro = new ResizeObserver(fit); ro.observe(box);
    last = performance.now(); raf = requestAnimationFrame(frame);
    return () => ro.disconnect();
  });
  onDestroy(() => cancelAnimationFrame(raf));
</script>

<div class="plan" bind:this={box}>
  <canvas bind:this={canvas} aria-label="The stage from above: fixtures and where their light lands" onpointermove={move} onpointerleave={() => (hover = null)} onpointerdown={click}></canvas>
  {#if hover}<div class="tip" style="left:{hover.x + 12}px;top:{hover.y + 12}px">{hover.text}</div>{/if}
</div>

<style>
  .plan { position: absolute; inset: 0; overflow: hidden; background: #060608; }
  canvas { display: block; cursor: crosshair; }
  .tip { position: absolute; pointer-events: none; padding: 4px 8px; border-radius: 6px; background: rgba(20, 20, 24, .92); box-shadow: inset 0 0 0 1px var(--line-3); font-size: 11.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>
