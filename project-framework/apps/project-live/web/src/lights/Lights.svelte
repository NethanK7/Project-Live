<!-- Lights, in Svelte: Show (play), Setup (the guided steps), Console (every detail). -->
<script lang="ts">
  import { Button, Pill, Tabs } from '@project-framework/ui';
  import Console from './Console.svelte';
  import Designer from './design/Designer.svelte';
  import Setup from './setup/Setup.svelte';
  import Show from './show/Show.svelte';
  import { fixAt, G, isAllOff, kindOf, live, send, toggleAllOff, ui } from './store.svelte';
  import { hang, PRESETS } from './stage3d/presets';
  import { toPlot } from './stage3d/rig3d';
  let { legacy }: { legacy: { render: () => string; live: () => void } } = $props();

  // A show that has never had a stage gets one (the Club preset, fixtures hung on its trusses), so the
  // 3D view is never an empty black room. Once only: after that the stage is whatever was designed.
  const checks = $derived((((G() as any)?.checks) || []).filter((c: string[]) => c[0] !== 'tip') as string[][]);
  let started = false;
  $effect(() => {
    const g = live.S?.lighting as any;
    if (!g || started || g.stage?.preset !== '') return;
    started = true;
    const st = PRESETS.club.make();
    send('light_stage', { stage: st });
    for (const [id, pos] of hang(st, g.fixtures.map((f: any) => ({ id: f.id, kind: kindOf(f) }))))
      send('light_fixture', { id, fields: { pos, rot: null, ...toPlot(pos, st) } });
  });
</script>

<div class="lv2">
  {#if !live.S?.lighting}
    <p class="none">Lighting is not available</p>
  {:else}
    <Tabs value={ui.tab} tabs={[['show', 'Show'], ['stage', 'Stage'], ['setup', 'Setup'], ['console', 'Console']]} onchange={v => (ui.tab = v)}>
      {#snippet end()}
        <Button size="xs" variant={G().listen === false ? 'danger' : 'ghost'} title="Kill switch for live mic / beat detection so room noise stops triggering the lights" onclick={() => send('light_set', { key: 'listen', value: G().listen === false })}>{G().listen === false ? 'Beat muted' : 'Beat mic'}</Button>
        <Button size="xs" variant={isAllOff() ? 'danger' : 'ghost'} title="Turn off all lights (stage fixtures and room lights)" onclick={toggleAllOff}>{isAllOff() ? 'Lights on' : 'All off'}</Button>
        {#if G().blackout}<Pill tone="live">Blackout</Pill>{/if}
        {#if checks.length}<Button size="xs" variant="ghost" title={checks.map(c => c[1]).join('\n')} onclick={() => fixAt('show')}>{checks.some(c => c[0] === 'bad') ? '⚠' : '•'} {checks.length} check{checks.length === 1 ? '' : 's'}</Button>{/if}
        {#if !live.connected}<Pill tone="warn">Engine offline</Pill>{/if}
        <Pill>{G().fixtures.length} fixtures</Pill><Pill>{Math.round(live.lights.bpm ?? G().bpm)} BPM</Pill>
      {/snippet}
    </Tabs>
    <div class="pf-page">
      {#if ui.tab === 'setup'}<Setup />{:else if ui.tab === 'stage'}<Designer />{:else if ui.tab === 'console'}<Console {legacy} />{:else}<Show />{/if}
    </div>
  {/if}
</div>

<style>
  .lv2 { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg); }
  .pf-page { flex: 1; min-height: 0; }
  .none { margin: auto; color: var(--text-2); }
</style>
