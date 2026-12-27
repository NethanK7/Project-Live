<!-- Lights › Setup: from an empty room to a show in five steps, each one checked off from the engine's
     state. Rig (fixtures, addresses, outputs) → Songs (audio, analysis) → Vibe (generate) → Timeline → Show. -->
<script lang="ts">
  import { Steps } from '@project-framework/ui';
  import { G, ui } from '../store.svelte';
  import Rig from './Rig.svelte';
  import Songs from './Songs.svelte';
  import Vibe from './Vibe.svelte';
  import Go from './Go.svelte';

  const lit = $derived(Object.values(G().tl_songs).filter(s => s.clips).length);
  const steps = $derived([
    { id: 'rig', title: 'Rig', done: G().fixtures.length > 0 },
    { id: 'songs', title: 'Songs', done: Object.values(G().tl_songs).some(s => s.analysed) },
    { id: 'vibe', title: 'Vibe', done: lit > 0 },
    { id: 'show', title: 'Show', done: lit > 0 && Object.values(G().outputs as Record<string, { protocol: string }>).some(o => o.protocol !== 'off') },
  ]);
  const at = $derived(steps.findIndex(s => s.id === ui.step));
  const next = () => (ui.step = steps[Math.min(steps.length - 1, at + 1)].id);
</script>

<div class="pf-setup">
  <div class="pf-steps"><Steps {steps} current={ui.step} onchange={id => (ui.step = id)} /></div>
  <div class="pf-body">
    {#if ui.step === 'songs'}<Songs {next} />{:else if ui.step === 'vibe'}<Vibe {next} />{:else if ui.step === 'show'}<Go />{:else}<Rig {next} />{/if}
  </div>
</div>

<style>
  .pf-setup { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .pf-steps { padding: 12px 14px; border-bottom: 1px solid var(--line); }
  .pf-body { flex: 1; min-height: 0; overflow: hidden; }
  :global(.lv2 .pf-step) { display: grid; gap: 16px; padding: 20px 24px; overflow: auto; height: 100%; align-content: start; }
  :global(.lv2 .pf-step h2) { font-size: 18px; font-weight: 600; letter-spacing: -.01em; }
  :global(.lv2 .pf-step .lead) { color: var(--text-2); max-width: 640px; margin-top: 4px; }
  :global(.lv2 .pf-card) { border-radius: var(--r-lg); background: var(--surface); box-shadow: inset 0 0 0 1px var(--line); padding: 14px; display: grid; gap: 12px; align-content: start; }
  :global(.lv2 .pf-card h3) { font-size: 13px; font-weight: 600; }
  :global(.lv2 .pf-next) { display: flex; justify-content: flex-end; gap: 8px; }
  :global(.lv2 .field) { height: 30px; padding: 0 9px; border: 0; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); min-width: 0; }
  :global(.lv2 table) { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  :global(.lv2 th) { text-align: left; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--text-3); padding: 6px 8px; border-bottom: 1px solid var(--line-2); }
  :global(.lv2 td) { padding: 4px 8px; border-bottom: 1px solid var(--line); height: 38px; }
  :global(.lv2 tr:hover td) { background: var(--surface-2); }
  :global(.lv2 .mono) { font: 12px var(--mono); font-variant-numeric: tabular-nums; }
</style>
