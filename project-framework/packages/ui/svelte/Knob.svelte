<!-- A rotary knob: drag up / down (Shift for fine), arrow keys, double-click to reset. -->
<script lang="ts">
  import { drag } from './drag';
  let { value, onchange, label = '', color = 'var(--accent)', reset = null, size = 40 }: {
    value: number; onchange: (v: number, done: boolean) => void; label?: string; color?: string; reset?: number | null; size?: number;
  } = $props();
  let live = $state<number | null>(null);
  const v = $derived(live ?? value);
  let start = 0, last = 0;
  const A = 135;                                         // the knob turns from -135° to +135°
  const arc = (t: number) => {
    const r = size / 2 - 3, c = size / 2, a0 = (-A - 90) * Math.PI / 180, a1 = (-A - 90 + 2 * A * t) * Math.PI / 180;
    const large = 2 * A * t > 180 ? 1 : 0;
    return `M ${c + r * Math.cos(a0)} ${c + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 1 ${c + r * Math.cos(a1)} ${c + r * Math.sin(a1)}`;
  };
  function key(e: KeyboardEvent) {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    onchange(Math.min(1, Math.max(0, value + d * (e.shiftKey ? 0.1 : 0.01))), true);
  }
</script>
<div class="knob" style="--c:{color};width:{size + 16}px">
  <svg width={size} height={size} role="slider" tabindex="0" aria-label={label || 'Knob'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}
    onkeydown={key} ondblclick={() => reset != null && onchange(reset, true)}
    {@attach drag({ onStart: () => { start = value; }, onMove: (_x, dy, e) => {
      live = Math.min(1, Math.max(0, start - dy / (e.shiftKey ? 600 : 160)));
      const now = performance.now(); if (now - last > 45) { last = now; onchange(live, false); } },
      onEnd: () => { if (live != null) onchange(live, true); live = null; } })}>
    <path d={arc(1)} class="bg" /><path d={arc(Math.max(0.001, v))} class="fg" />
    <line x1={size / 2} y1={size / 2} x2={size / 2} y2="7" transform="rotate({-A + 2 * A * v} {size / 2} {size / 2})" />
  </svg>
  {#if label}<span>{label}</span>{/if}
</div>
<style>
  .knob { display: grid; justify-items: center; gap: 2px; }
  svg { cursor: ns-resize; touch-action: none; border-radius: 50%; background: radial-gradient(circle at 50% 35%, #2a2a2a, #121212 70%); box-shadow: 0 1px 2px rgba(0,0,0,.6), inset 0 0 0 1px var(--line-2); }
  path { fill: none; stroke-width: 3; stroke-linecap: round; }
  .bg { stroke: var(--surface-3); }
  .fg { stroke: var(--c); }
  line { stroke: #f2f2f2; stroke-width: 2; stroke-linecap: round; }
  span { font-size: 10.5px; color: var(--text-2); }
</style>
