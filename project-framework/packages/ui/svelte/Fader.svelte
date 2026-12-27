<!-- A fader (horizontal or vertical). onchange(v, done): done is false while dragging, true on release.
     Arrow keys nudge by 1%, Shift by 10%. Double-click resets to `reset` when given. -->
<script lang="ts">
  import { drag } from './drag';
  let { value, onchange, label = '', vertical = false, color = 'var(--text)', reset = null, unit = '%', scale = 100 }: {
    value: number; onchange: (v: number, done: boolean) => void; label?: string; vertical?: boolean;
    color?: string; reset?: number | null; unit?: string; scale?: number;
  } = $props();
  let track: HTMLDivElement;
  let live = $state<number | null>(null);
  const v = $derived(live ?? value);
  let last = 0;
  function at(e: PointerEvent) {
    const r = track.getBoundingClientRect();
    const t = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.min(1, Math.max(0, t));
  }
  function send(x: number, done: boolean) {
    const now = performance.now();
    if (done || now - last > 45) { last = now; onchange(Math.round(x * 1000) / 1000, done); }
  }
  function key(e: KeyboardEvent) {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    onchange(Math.min(1, Math.max(0, value + d * (e.shiftKey ? 0.1 : 0.01))), true);
  }
</script>
<div class={['fader', { vertical }]} style="--v:{v};--c:{color}">
  {#if label}<span class="lbl">{label}</span>{/if}
  <div class="pf-track" bind:this={track} role="slider" tabindex="0" aria-label={label || 'Fader'} aria-valuemin={0} aria-valuemax={scale}
    aria-valuenow={Math.round(v * scale)} aria-orientation={vertical ? 'vertical' : 'horizontal'} onkeydown={key}
    ondblclick={() => reset != null && onchange(reset, true)}
    {@attach drag({ onStart: e => { live = at(e); send(live, false); }, onMove: (_x, _y, e) => { live = at(e); send(live, false); },
      onEnd: (_m, e) => { const x = at(e); live = null; send(x, true); } })}>
    <i class="fill"></i><i class="cap"></i>
  </div>
  <output>{Math.round(v * scale)}{unit}</output>
</div>
<style>
  .fader { display: grid; grid-template-columns: auto minmax(0, 1fr) 40px; align-items: center; gap: 10px; width: 100%; }
  .lbl { color: var(--text-2); font-size: 12px; min-width: 56px; }
  output { font: 11px var(--mono); color: var(--text-2); text-align: right; font-variant-numeric: tabular-nums; }
  .pf-track { position: relative; height: 22px; cursor: ew-resize; touch-action: none; }
  .pf-track::before { content: ''; position: absolute; left: 0; right: 0; top: 9px; height: 4px; border-radius: 4px; background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--line-2); }
  .fill { position: absolute; left: 0; top: 9px; height: 4px; width: calc(var(--v) * 100%); border-radius: 4px; background: var(--c); opacity: .9; }
  .cap { position: absolute; top: 3px; left: calc(var(--v) * 100% - 8px); width: 16px; height: 16px; border-radius: 50%; background: #f5f5f5;
    box-shadow: 0 1px 3px rgba(0,0,0,.6), 0 0 0 .5px rgba(0,0,0,.4); transition: transform .1s; }
  .pf-track:active .cap { transform: scale(1.12); }
  .vertical { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr) auto; justify-items: center; height: 100%; gap: 6px; }
  .vertical .pf-track { width: 30px; height: 100%; min-height: 90px; cursor: ns-resize; }
  .vertical .pf-track::before { left: 13px; right: auto; top: 0; bottom: 0; width: 4px; height: auto; }
  .vertical .fill { left: 13px; top: auto; bottom: 0; width: 4px; height: calc(var(--v) * 100%); }
  .vertical .cap { left: 3px; top: auto; bottom: calc(var(--v) * 100% - 6px); width: 24px; height: 12px; border-radius: 3px;
    background: linear-gradient(#fafafa, #cfcfcf); }
  .vertical .lbl { min-width: 0; font-size: 11px; }
  .vertical output { text-align: center; }
</style>
