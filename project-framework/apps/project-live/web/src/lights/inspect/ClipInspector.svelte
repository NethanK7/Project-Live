<script lang="ts">
  import { Button, ColorDot, Fader, Panel, Prop, Segmented, Select, Toggle } from '@project-framework/ui';
  import { mmss } from '/framework/kit.js';
  import { G, send, timeline, ui, type Clip, type Lane } from '../store.svelte';

  const t = $derived(timeline());
  const ln = $derived(t?.lanes.find(x => x.id === ui.clip?.lane) as Lane | undefined);
  const c = $derived(ln?.clips.find(x => x.id === ui.clip?.clip) as Clip | undefined);
  const save = (patch: Partial<Clip>) => { if (c && ln && ui.song) send('light_tl_clip', { song: ui.song, lane: ln.id, clip: { ...c, ...patch } }); };
  const lane = (fields: Partial<Lane>) => { if (ln && ui.song) send('light_tl_lane', { song: ui.song, lane: ln.id, fields }); };
  const RATES: [string, string][] = [['0.25', '¼'], ['0.5', '½'], ['1', '1'], ['2', '2'], ['4', '4']];
</script>

{#if c && ln}
  <Panel title={c.kind === 'hit' ? 'Hit' : 'Clip'}>
    {#snippet actions()}<span class="muted">{ln.name}</span>{/snippet}
    <div class="times"><label>Start<input class="num" type="number" step="0.1" value={c.start} onchange={e => save({ start: Number(e.currentTarget.value) })} /></label>
      <label>End<input class="num" type="number" step="0.1" value={c.end} onchange={e => save({ end: Number(e.currentTarget.value) })} /></label>
      <span class="len">{mmss(c.end - c.start)}</span></div>
    <div class="cols">
      {#each c.colors as col, i (i)}<ColorDot value={col} size={28} label="Colour {i + 1}" onchange={hex => { const cs = [...c.colors]; cs[i] = hex; save({ colors: cs }); }} />{/each}
      {#if c.colors.length < 6}<Button size="xs" icon="plus" label="Add a colour" onclick={() => save({ colors: [...c.colors, c.colors.at(-1)!] })} />{/if}
      {#if c.colors.length > 1}<Button size="xs" variant="ghost" label="Remove a colour" onclick={() => save({ colors: c.colors.slice(0, -1) })}>−</Button>{/if}
    </div>
    <Fader label={c.from != null ? 'To' : 'Level'} value={c.level} onchange={(v, done) => done && save({ level: v })} />
    {#if c.kind === 'look'}
      <Prop label="Ramp" hint="Fade from one level to the other"><Toggle checked={c.from != null} label="Ramp" onchange={on => save({ from: on ? 0 : null })} /></Prop>
      {#if c.from != null}<Fader label="From" value={c.from} onchange={(v, done) => done && save({ from: v })} />{/if}
      <Prop label="Effect"><Select value={c.fx || ''} options={[['', 'None (steady)'], ...Object.entries(G().fx_types) as [string, string][]]} onchange={v => save({ fx: v || null })} /></Prop>
      {#if c.fx}<Prop label="Speed" hint="cycles per beat"><Segmented size="xs" value={String(c.rate ?? 1)} options={RATES} onchange={v => save({ rate: Number(v) })} /></Prop>{/if}
    {/if}
    <div class="pf-foot"><Button size="sm" variant="ghost" onclick={() => { if (ui.song) send('light_tl_clip_delete', { song: ui.song, lane: ln.id, clip: c.id }); ui.clip = { lane: ln.id }; }}>Delete clip</Button>
      <span class="grow"></span><Button size="xs" onclick={() => (ui.clip = null)}>Done</Button></div>
  </Panel>
{:else if ln}
  <Panel title="Lane">
    <Prop label="Name"><input class="text" value={ln.name} onchange={e => lane({ name: e.currentTarget.value })} /></Prop>
    <Prop label="Fixtures"><Select value={ln.group || ''} options={[['', ln.fixtures ? `Picked by role (${ln.fixtures.length} lights)` : 'All fixtures'], ...G().groups.map(x => [x.id, x.name] as [string, string])]} onchange={v => lane({ group: v || null })} /></Prop>
    <Prop label="Role" hint="How Generate writes it"><Select value={ln.role} options={[['front', 'Front / key light'], ['wash', 'Wash / pars'], ['floor', 'Floor & cyc'], ['movers', 'Moving heads'], ['strobe', 'Strobe hits']]} onchange={v => lane({ role: v as Lane['role'] })} /></Prop>
    <div class="pf-foot"><Button size="sm" variant="ghost" onclick={() => { if (ui.song) send('light_tl_lane_delete', { song: ui.song, lane: ln.id }); ui.clip = null; }}>Delete lane</Button>
      <span class="grow"></span><Button size="xs" onclick={() => (ui.clip = null)}>Done</Button></div>
  </Panel>
{/if}

<style>
  .muted { color: var(--text-3); font-size: 11.5px; }
  .times { display: flex; align-items: flex-end; gap: 8px; }
  .times label { display: grid; gap: 3px; font-size: 11px; color: var(--text-3); }
  .num, .text { height: 28px; width: 80px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); font: 12px var(--mono); }
  .text { width: 100%; font: inherit; }
  .len { margin-left: auto; font: 11px var(--mono); color: var(--text-3); padding-bottom: 6px; }
  .cols { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .pf-foot { display: flex; align-items: center; gap: 6px; padding-top: 4px; }
</style>
