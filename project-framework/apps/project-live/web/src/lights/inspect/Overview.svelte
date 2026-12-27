<!-- Nothing selected: the band part by part (what each reacts with) and the song's cues. -->
<script lang="ts">
  import { Button, Meter, Panel } from '@project-framework/ui';
  import { ACTION, cueName, G, live, react, send, STEMS, ui } from '../store.svelte';

  const main = $derived(G().cuelists[0]);
  const cur = $derived(G().playing[main.id as 'looks']?.index as number | null);
  const S = $derived((live.lights.stems || {}) as Record<string, [number, number]>);
  const eqPeak = $derived(Math.max(0, ...((live.lights.eq || []) as number[])));
</script>

<Panel title="The band, part by part">
  <div class="pf-parts">
    {#each G().parts as p (p)}
      {const r = $derived(react(p))}
      <button type="button" class={['pf-part', { off: !r.on }]} style="--sc:{STEMS[p][1]}" onclick={() => { ui.stem = p; ui.clip = null; }}>
        <span>{STEMS[p][0]}</span><Meter value={S[p]?.[0] || 0} color={STEMS[p][1]} hit={(S[p]?.[1] || 0) > 0.5} /><small>{r.on ? ACTION[r.action].split(' (')[0] : 'Muted'}</small></button>
    {/each}
    <button type="button" class={['pf-part', { off: !G().eq.on }]} style="--sc:#35e07a" onclick={() => { ui.stem = 'eq'; ui.clip = null; }}>
      <span>EQ</span><Meter value={eqPeak} color="#35e07a" /><small>{G().eq.on ? 'Across the rig' : 'Off'}</small></button>
  </div>
</Panel>
<Panel title={main.name}>
  <div class="cues">
    {#each main.cues as c, i (c.id)}
      {const cols = $derived(G().looks[i]?.colors || ['#000000'])}
      <button type="button" class={['cue', { sel: i === cur }]} style="--a:{cols[0]};--b:{cols.at(-1)}" onclick={() => send('light_go', { list: main.id, cue: c.id })}>{c.name}</button>
    {:else}<p class="hint">No cues yet</p>{/each}
  </div>
  <div class="pf-row"><Button size="sm" disabled={!cur} onclick={() => send('light_back', { list: main.id })}>Back</Button>
    <Button size="sm" variant="go" onclick={() => send('light_go', { list: main.id })}>GO</Button><span class="hint">Now: {cueName(main, cur)}</span></div>
</Panel>

<style>
  .pf-parts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .pf-part { display: grid; gap: 5px; padding: 8px 10px; border: 0; border-radius: var(--r-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2), inset 3px 0 0 var(--sc);
    text-align: left; cursor: pointer; color: var(--text); }
  .pf-part:hover { background: var(--surface-3); }
  .pf-part span { font-weight: 600; font-size: 12px; }
  .pf-part small { color: var(--text-3); font-size: 10.5px; }
  .pf-part.off { opacity: .45; box-shadow: inset 0 0 0 1px var(--line-2); }
  .cues { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
  .cue { height: 44px; padding: 0 8px; border: 0; border-radius: var(--r-sm); cursor: pointer; color: #fff; font-size: 11.5px; font-weight: 600; text-shadow: 0 1px 2px rgba(0,0,0,.6);
    background: linear-gradient(135deg, color-mix(in srgb, var(--a) 60%, #000), color-mix(in srgb, var(--b) 40%, #000)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
  .cue:hover { filter: brightness(1.2); }
  .cue.sel { box-shadow: inset 0 0 0 2px #fff, 0 0 12px color-mix(in srgb, var(--a) 50%, transparent); }
  .pf-row { display: flex; align-items: center; gap: 6px; }
  .hint { color: var(--text-3); font-size: 11.5px; margin: 0; }
</style>
