<!-- How the lights react to one part of the band (kick, snare...), or to the EQ across the rig. -->
<script lang="ts">
  import { Button, ColorDot, Fader, Panel, Prop, Select, Toggle } from '@project-framework/ui';
  import { ACTION, G, live, react, send, STEMS, ui } from '../store.svelte';

  const p = $derived(ui.stem!);
  const groups = $derived([['', 'All fixtures'], ...G().groups.map(x => [x.id, x.name])] as [string, string][]);
  const rule = (patch: object) => send('light_set', { key: 'react', value: { part: p, ...patch } });
  const eq = (patch: object) => send('light_set', { key: 'eq', value: patch });
  const bands = $derived((live.lights.eq || []) as number[]);
</script>

{#if p === 'eq'}
  <Panel title="EQ · the sound across the rig">
    {#snippet actions()}<Button size="xs" onclick={() => (ui.stem = null)}>Done</Button>{/snippet}
    <div class="eq">{#each Array.from({ length: 8 }) as _, k (k)}<i style="--v:{Math.min(1, bands[k] || 0)};--h:{140 - k * 16}"></i>{/each}</div>
    <Prop label="On the lights"><Toggle checked={G().eq.on} label="Show the EQ on the lights" onchange={on => eq({ on })} /></Prop>
    <Prop label="Fixtures"><Select value={(G().eq.group as string) || ''} options={groups} onchange={v => eq({ group: v || null })} /></Prop>
    <Fader label="Amount" value={G().eq.amount} onchange={(v, done) => done && eq({ amount: v })} />
    <p class="hint">Lowest frequencies on the left of the stage, highest on the right, in the colours of the look that is playing.</p>
  </Panel>
{:else}
  {const r = $derived(react(p))}
  <Panel title="{STEMS[p][0]} · how the lights react">
    {#snippet actions()}<Button size="xs" onclick={() => (ui.stem = null)}>Done</Button>{/snippet}
    <Prop label="Listen to it"><Toggle checked={r.on} label="React to the {p}" onchange={on => rule({ on })} /></Prop>
    <Prop label="Reaction"><Select value={r.action} options={G().react_actions.map(a => [a, ACTION[a]] as [string, string])} onchange={v => rule({ action: v })} /></Prop>
    <Prop label="Fixtures"><Select value={r.group || ''} options={groups} onchange={v => rule({ group: v || null })} /></Prop>
    <Fader label="Amount" value={r.amount} color={STEMS[p][1]} onchange={(v, done) => done && rule({ amount: v })} />
    {#if r.action === 'flash'}<Prop label="Colour"><ColorDot value={r.color || '#ffffff'} onchange={color => rule({ color })} /></Prop>{/if}
    <p class="hint">Live: heard from the band as it plays. While a timeline plays here: from the song's analysed stems.</p>
  </Panel>
{/if}

<style>
  .eq { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; height: 70px; align-items: end; padding: 6px; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); }
  .eq i { height: 100%; border-radius: 3px; transform-origin: bottom; transform: scaleY(var(--v)); transition: transform 90ms linear;
    background: linear-gradient(hsl(var(--h) 90% 60%), hsl(var(--h) 90% 35%)); }
  .hint { color: var(--text-3); font-size: 11.5px; margin: 0; }
</style>
