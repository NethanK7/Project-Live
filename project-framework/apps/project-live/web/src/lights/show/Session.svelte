<!-- Session (as in Ableton Live): looks down the side, fixture groups across. Click a cell to launch
     that look on that group, a Scene to launch it everywhere, ■ to stop a group. Launches land on the
     next bar (or beat); Back to Arrangement hands the lights back to the song. -->
<script lang="ts">
  import { Button, Empty, Segmented } from '@project-framework/ui';
  import { G, live, send } from '../store.svelte';
  import ViewSwitch from './ViewSwitch.svelte';

  const main = $derived(G().cuelists[0]);
  const playing = $derived((live.lights.session || {}) as Record<string, string>);
  const queued = $derived(new Set(((live.lights.queued || []) as [number, string, string | null][]).map(q => `${q[1]}|${q[2] ?? ''}`)));
  const beat = $derived(live.lights.beat ?? 0);
  const launch = (group: string | null, cue: string | null) => send('light_launch', { group, cue });
</script>

<div class="pf-session">
  <header class="head">
    <ViewSwitch />
    <span class="grow"></span>
    <span class="muted">Launch on</span>
    <Segmented size="xs" label="Launch quantize" value={G().quantize} onchange={v => send('light_set', { key: 'quantize', value: v })} options={[['bar', '1 Bar'], ['beat', '1 Beat'], ['none', 'Now']]} />
    <Button size="sm" title="Stop every clip: the song’s lighting takes over again" onclick={() => launch(null, null)}>Back to Arrangement</Button>
  </header>
  {#if G().groups.length && main.cues.length}
    <div class="grid" style="--cols:{G().groups.length}">
      {#each G().groups as g (g.id)}<div class="col">{g.name}<small>{g.fixtures.length}</small></div>{/each}<div class="col scene">Scenes</div>
      {#each main.cues as c, i (c.id)}
        {const cols = $derived(G().looks[i]?.colors || ['#333'])}
        {#each G().groups as g (g.id)}
          <button type="button" class={['cell', { playing: playing[g.id] === c.id, queued: queued.has(`${g.id}|${c.id}`) }]} style="--a:{cols[0]};--b:{cols.at(-1)};--p:{(beat % 4) / 4}"
            title="Launch {c.name} on {g.name}" onclick={() => launch(g.id, c.id)}><i class="tri"></i><span>{c.name}</span></button>
        {/each}
        <button type="button" class="cell scene" style="--a:{cols[0]};--b:#000" onclick={() => launch(null, c.id)}><i class="tri"></i><span>Scene {i + 1}</span></button>
      {/each}
      {#each G().groups as g (g.id)}<button type="button" class="cell stop" aria-label="Stop {g.name}" onclick={() => launch(g.id, null)}>■</button>{/each}<span></span>
    </div>
  {:else}
    <Empty icon="grid" title="Nothing to launch yet" text="Make fixture groups and looks in Setup to launch them here." />
  {/if}
</div>

<style>
  .pf-session { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .muted { color: var(--text-3); font-size: 12px; }
  .grid { flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(var(--cols), minmax(110px, 1fr)) 110px; grid-auto-rows: 38px; gap: 3px; padding: 10px 14px; align-content: start; }
  .col { display: flex; align-items: center; gap: 6px; padding: 0 8px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--text-2);
    border-bottom: 2px solid var(--line-2); }
  .col small { color: var(--text-3); font-weight: 400; }
  .col.scene { color: var(--text-3); }
  .cell { position: relative; display: flex; align-items: center; gap: 6px; padding: 0 8px; border: 0; border-radius: 4px; cursor: pointer; overflow: hidden;
    background: linear-gradient(90deg, color-mix(in srgb, var(--a) 55%, #000), color-mix(in srgb, var(--b) 35%, #000)); color: #fff; font-size: 12px; font-weight: 500;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); text-align: left; transition: filter .1s; }
  .cell:hover { filter: brightness(1.25); }
  .cell span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
  .tri { width: 0; height: 0; border-left: 7px solid rgba(255,255,255,.55); border-top: 5px solid transparent; border-bottom: 5px solid transparent; flex: none; }
  .playing { box-shadow: inset 0 0 0 2px var(--pvw), 0 0 14px color-mix(in srgb, var(--a) 60%, transparent); }
  .playing .tri { border-left-color: var(--pvw); }
  .playing::after { content: ''; position: absolute; left: 0; bottom: 0; height: 2px; width: calc(var(--p) * 100%); background: var(--pvw); }
  .queued { animation: blink .4s steps(2) infinite; }
  .queued .tri { border-left-color: var(--pvw); }
  @keyframes blink { 50% { filter: brightness(1.7); } }
  @media (prefers-reduced-motion: reduce) { .queued { animation: none; box-shadow: inset 0 0 0 2px var(--pvw); } }
  .scene { background: var(--surface-2); color: var(--text-2); }
  .stop { justify-content: center; background: var(--surface); color: var(--text-3); font-size: 11px; }
  .stop:hover { color: var(--pgm); }
</style>
