<!-- Lights, in Svelte: Show (play), Setup (the guided steps), Console (every detail). -->
<script lang="ts">
  import { Pill, Tabs } from '@project-framework/ui';
  import Console from './Console.svelte';
  import Setup from './setup/Setup.svelte';
  import Show from './show/Show.svelte';
  import { G, live, ui } from './store.svelte';
  let { legacy }: { legacy: { render: () => string; live: () => void } } = $props();
</script>

<div class="lv2">
  {#if !live.S?.lighting}
    <p class="none">Lighting is not available</p>
  {:else}
    <Tabs value={ui.tab} tabs={[['show', 'Show'], ['setup', 'Setup'], ['console', 'Console']]} onchange={v => (ui.tab = v)}>
      {#snippet end()}
        {#if G().blackout}<Pill tone="live">Blackout</Pill>{/if}
        {#if !live.connected}<Pill tone="warn">Engine offline</Pill>{/if}
        <Pill>{G().fixtures.length} fixtures</Pill><Pill>{Math.round(live.lights.bpm ?? G().bpm)} BPM</Pill>
      {/snippet}
    </Tabs>
    <div class="pf-page">
      {#if ui.tab === 'setup'}<Setup />{:else if ui.tab === 'console'}<Console {legacy} />{:else}<Show />{/if}
    </div>
  {/if}
</div>

<style>
  .lv2 { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg); }
  .pf-page { flex: 1; min-height: 0; }
  .none { margin: auto; color: var(--text-2); }
</style>
