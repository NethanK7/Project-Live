<!-- The programmer: set the selected fixtures' intensity, colour, aim and effects by hand.
     What you set wins over the cues until Clear; Record stores the stage as a new cue. -->
<script lang="ts">
  import { Button, drag, Fader, Panel, Segmented, Select } from '@project-framework/ui';
  import { G, profiles, send, SWATCHES, ui } from '../store.svelte';

  const ids = $derived(ui.sel.filter(id => G().fixtures.some(f => f.id === id)));
  const has = $derived(new Set(ids.flatMap(id => profiles()[G().fixtures.find(f => f.id === id)!.profile]?.channels.map((c: any) => c.attr) || [])));
  const pv = $derived(((G().programmer as Record<string, Record<string, number>>)[String(ids[0])] || {}) as Record<string, number>);
  const mover = $derived(has.has('pan') || has.has('tilt'));
  const OTHER = (a: string) => !['dim', 'r', 'g', 'b', 'w', 'a', 'uv', 'pan', 'tilt', 'ch'].includes(a);
  const prog = (values: object) => send('light_prog', { fixtures: ids, values });
  let fxType = $state('wave'), fxRate = $state('1'), recName = $state(''), recList = $state('');
  let pad = $state<HTMLDivElement>();
  let aim = $state<[number, number] | null>(null);
  let last = 0;
  function at(e: PointerEvent): [number, number] {
    const r = pad!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
  }
  function aimTo(e: PointerEvent, done: boolean) {
    aim = at(e);
    const now = performance.now();
    if (done || now - last > 45) { last = now; prog({ pan: aim[0], tilt: aim[1] }); }
    if (done) aim = null;
  }
  const hex = $derived('#' + ['r', 'g', 'b'].map(a => Math.round((pv[a] ?? 1) * 255).toString(16).padStart(2, '0')).join(''));
</script>

{#if !ids.length}
  <Panel title="Programmer"><p class="hint">Select fixtures on the stage (Shift adds) or pick a group, then set their intensity, colour and position here.</p>
    <div class="groups">{#each G().groups as g (g.id)}<button type="button" class="pf-chip" onclick={() => (ui.sel = [...g.fixtures])}>{g.name}</button>{/each}
      <button type="button" class="pf-chip" onclick={() => (ui.sel = G().fixtures.map(f => f.id))}>All</button></div>
    {#if Object.keys(G().programmer).length || G().prog_fx.length}<Button size="sm" onclick={() => send('light_clear', {})}>Clear programmer</Button>{/if}
  </Panel>
{:else}
  <Panel title="Programmer · {ids.length} fixture{ids.length === 1 ? '' : 's'}">
    {#snippet actions()}<Button size="xs" onclick={() => (ui.sel = [])}>Done</Button>{/snippet}
    <Fader label="Intensity" value={pv.dim ?? 0} onchange={v => prog({ dim: v })} />
    <div class="pf-quick">{#each [0, 25, 50, 75, 100] as v (v)}<Button size="xs" onclick={() => prog({ dim: v / 100 })}>{v === 100 ? 'Full' : v ? v + '%' : 'Out'}</Button>{/each}</div>
    {#if has.has('r') || has.has('uv')}
      <div class="pf-swatches">
        {#each SWATCHES as [c, n] (c)}<button type="button" class="pf-sw" style="--c:{c}" title={n} aria-label={n}
          onclick={() => prog({ hex: c, ...(ids.some(id => ((G().programmer as any)[String(id)]?.dim ?? 0) > 0) ? {} : { dim: 1 }) })}></button>{/each}
        <label class="pf-sw pick" title="Any colour"><input type="color" value={hex} aria-label="Colour" oninput={e => prog({ hex: e.currentTarget.value })} /></label>
      </div>
    {/if}
    {#each ['w', 'a', 'uv'].filter(a => has.has(a)) as a (a)}<Fader label={(G().attrs as any)[a]} value={pv[a] ?? 0} onchange={v => prog({ [a]: v })} />{/each}
    {#if mover}
      <div class="pf-aim">
        <div class="pad" bind:this={pad} role="slider" tabindex="0" aria-label="Aim: pan and tilt" aria-valuenow={Math.round((pv.pan ?? 0.5) * 100)}
          {@attach drag({ onStart: e => aimTo(e, false), onMove: (_x, _y, e) => aimTo(e, false), onEnd: (_m, e) => aimTo(e, true) })}>
          <i style="left:{(aim?.[0] ?? pv.pan ?? 0.5) * 100}%;top:{(1 - (aim?.[1] ?? pv.tilt ?? 0.5)) * 100}%"></i><span>Pan ↔ · Tilt ↕</span></div>
        <!-- real travel: 0.5 is straight down; a tilt of 0.11 is about 30° -->
        <div class="presets"><Button size="xs" onclick={() => prog({ pan: 0.5, tilt: 0.5 })}>Down</Button><Button size="xs" onclick={() => prog({ pan: 0.5, tilt: 0.66 })}>Crowd</Button>
          <Button size="xs" onclick={() => prog({ pan: 0.5, tilt: 0.38 })}>Band</Button><Button size="xs" onclick={() => prog({ pan: 0.44, tilt: 0.6 })}>Left</Button><Button size="xs" onclick={() => prog({ pan: 0.56, tilt: 0.6 })}>Right</Button></div>
      </div>
    {/if}
    {#each [...has].filter(OTHER) as a (a)}<Fader label={(G().attrs as any)[a] || a} value={pv[a] ?? 0} onchange={v => prog({ [a]: v })} />{/each}
    <div class="fx"><Select label="Effect" value={fxType} options={Object.entries(G().fx_types).filter(([t]) => (G().fx_moves as any)[t] !== 'position' || mover) as [string, string][]} onchange={v => (fxType = v)} />
      <Segmented size="xs" label="Speed per beat" value={fxRate} options={[['0.25', '¼'], ['0.5', '½'], ['1', '1'], ['2', '2'], ['4', '4']]} onchange={v => (fxRate = v)} />
      <Button size="sm" icon="plus" onclick={() => send('light_fx', { fx: { type: fxType, fixtures: ids, rate: Number(fxRate), spread: 1, size: 0.9, colors: ['#ff0000', '#ffb000', '#00ff40', '#0040ff', '#c000ff'] } })}>Add</Button></div>
    {#if G().prog_fx.length}<div class="groups">{#each G().prog_fx as f, i (i)}<button type="button" class="pf-chip" title="Remove" onclick={() => send('light_fx_remove', { index: i })}>{(G().fx_types as any)[(f as any).type]} · {(f as any).fixtures.length} ✕</button>{/each}</div>{/if}
    <div class="pf-record"><Select label="Record into" value={recList || G().cuelists[0].id} options={G().cuelists.map(l => [l.id, l.name] as [string, string])} onchange={v => (recList = v)} />
      <input class="text" placeholder="Cue name" bind:value={recName} onkeydown={e => { if (e.key === 'Enter') { send('light_record', { list: recList || G().cuelists[0].id, name: recName || null }); recName = ''; } }} />
      <Button size="sm" variant="danger" icon="record" title="Store what is on stage now as a new cue" onclick={() => { send('light_record', { list: recList || G().cuelists[0].id, name: recName || null }); recName = ''; }}>Record</Button></div>
    <div class="pf-foot"><Button size="sm" onclick={() => send('light_clear', {})}>Clear</Button><span class="hint">hands the fixtures back to the cues</span></div>
  </Panel>
{/if}

<style>
  .hint { color: var(--text-3); font-size: 11.5px; margin: 0; }
  .groups, .pf-quick, .presets { display: flex; gap: 4px; flex-wrap: wrap; }
  .pf-chip { height: 24px; padding: 0 10px; border: 0; border-radius: 20px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); cursor: pointer; font-size: 12px; }
  .pf-chip:hover { color: var(--text); }
  .pf-swatches { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; }
  .pf-sw { position: relative; aspect-ratio: 1; border: 0; border-radius: 6px; background: var(--c); cursor: pointer; box-shadow: inset 0 0 0 1px rgba(255,255,255,.15); }
  .pf-sw:hover { transform: scale(1.08); box-shadow: 0 0 10px var(--c); }
  .pick { background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); }
  .pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .pf-aim { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
  .pad { position: relative; aspect-ratio: 1.6; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); cursor: crosshair; touch-action: none;
    background-image: linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px); background-size: 25% 25%; }
  .pad i { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px rgba(10,132,255,.3), 0 0 12px var(--accent); }
  .pad span { position: absolute; bottom: 4px; right: 6px; font-size: 10px; color: var(--text-3); }
  .presets { flex-direction: column; }
  .fx, .pf-record { display: flex; gap: 6px; align-items: center; }
  .text { flex: 1; min-width: 0; height: 28px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); }
  .pf-foot { display: flex; gap: 8px; align-items: center; }
</style>
