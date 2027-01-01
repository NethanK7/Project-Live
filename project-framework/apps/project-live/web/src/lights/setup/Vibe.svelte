<!-- Step 3, the vibe: say how it should feel in plain words; Project Live writes every song's lighting
     to its beats and sections (colour changes on the beat, punches on the kick, movers on the guitar). -->
<script lang="ts">
  import { Button, Icon, Pill } from '@project-framework/ui';
  import { DEFAULT_VIBE, G, openSong, send, songs, ui, VIBES } from '../store.svelte';
  import { POSITIONS } from '../stage3d/positions';
  import { toPlot } from '../stage3d/rig3d';
  let { next }: { next: () => void } = $props();

  const analysed = $derived(songs().filter(s => G().tl_songs[s.id]?.analysed));
  let picked = $state<string[]>([]);
  $effect(() => { if (!picked.length && analysed.length) picked = analysed.map(s => s.id); });
  const vibe = () => ui.vibe.trim() || DEFAULT_VIBE;
  function generate() {
    for (const id of picked) send('light_tl_generate', { song: id, vibe: vibe() });
    if (picked[0]) { ui.song = picked[0]; send('light_tl_open', { song: picked[0] }); }     // its plan shows below
  }
  const brief = $derived(G().timeline?.parsed);
  /** Add a missing lighting position (the same as the Stage tab's), then write the songs again with it. */
  function addPosition(id: string) {
    const st = G().stage as any, r = POSITIONS[id].make(st);
    if (r.objects.length) send('light_stage', { stage: { ...st, objects: [...st.objects, ...r.objects] } });
    let fid = Math.max(0, ...G().fixtures.map(f => f.id));
    for (const f of r.fixtures) {
      send('light_patch', { profile: f.profile, count: 1, universe: 1, group: r.group });
      send('light_fixture', { id: ++fid, fields: { pos: f.pos, rot: f.rot, ...toPlot(f.pos, st) } });
    }
    generate();
  }
</script>

<div class="pf-step">
  <div><h2>Describe the vibe</h2><p class="lead">Pick a starting point or write your own. Say it like you'd tell a lighting designer: colours (“deep red and gold”, “no blue”), the genre or mood, each section (“chorus in gold”, “dark verses”, “blackout before the drop”), where the heads go (“beams into the air”, “on the crowd”), strobes, and how punchy. Every light is used for what it's best at, from where it hangs.</p></div>
  <div class="pf-card">
    <div class="presets">{#each VIBES as [name, text] (name)}<button type="button" class={['preset', { on: ui.vibe === text }]} onclick={() => (ui.vibe = text)}><b>{name}</b><span>{text}</span></button>{/each}</div>
    <div class="ask"><Icon name="sparkle" /><input placeholder={DEFAULT_VIBE} bind:value={ui.vibe} aria-label="Describe the vibe" onkeydown={e => e.key === 'Enter' && generate()} /></div>
  </div>
  <div class="pf-card">
    <div class="pf-h"><h3>Write it for</h3><span class="grow"></span>
      <Button size="xs" variant="ghost" onclick={() => (picked = picked.length === analysed.length ? [] : analysed.map(s => s.id))}>{picked.length === analysed.length ? 'None' : 'All'}</Button></div>
    {#if analysed.length}
      <div class="songs">{#each analysed as s (s.id)}
        <label class="song"><input type="checkbox" checked={picked.includes(s.id)} onchange={e => (picked = e.currentTarget.checked ? [...picked, s.id] : picked.filter(x => x !== s.id))} />
          <span>{s.title}</span>{#if G().tl_songs[s.id]?.clips}<Pill tone="ok">{G().tl_songs[s.id].clips}</Pill>{/if}
          <button type="button" class="open" onclick={() => { openSong(s.id); ui.tab = 'show'; ui.view = 'arrangement'; }}>Open</button></label>
      {/each}</div>
    {:else}<p class="muted">Analyse a song first (step 2).</p>{/if}
    <div class="pf-row"><Button variant="primary" size="md" icon="sparkle" disabled={!picked.length} onclick={generate}>Generate for {picked.length} song{picked.length === 1 ? '' : 's'}</Button>
      <span class="muted">Re-generating replaces the song's lighting. Edit it after on the timeline.</span></div>
  </div>
  {#if brief?.plan}
    <div class="pf-card">
      <h3>The plan for “{songs().find(s => s.id === G().timeline?.song)?.title}”</h3>
      {#if brief.understood.length}<div class="heard">{#each brief.understood as w (w)}<span class="pf-tag">{w}</span>{/each}</div>{/if}
      <div class="pal">{#each brief.palette as c (c)}<i style="background:{c}"></i>{/each}</div>
      <ul class="plan">{#each brief.plan as [name, n, what] (name)}<li><b>{name}</b><span class="n">{n}</span><span>{what}</span></li>{/each}</ul>
      {#each brief.advice ?? [] as [text, pos] (text)}
        <div class="tip"><span>{text}</span>{#if pos && POSITIONS[pos]}<Button size="xs" icon="plus" onclick={() => addPosition(pos)}>Add {POSITIONS[pos].title.toLowerCase()}</Button>{/if}</div>
      {/each}
    </div>
  {/if}
  <div class="pf-next"><Button variant="primary" size="md" disabled={!Object.values(G().tl_songs).some(s => s.clips)} onclick={next}>Next: the show →</Button></div>
</div>

<style>
  .presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
  .preset { display: grid; gap: 4px; padding: 10px 12px; border: 0; border-radius: var(--r); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); text-align: left; cursor: pointer; color: var(--text); }
  .preset span { color: var(--text-3); font-size: 11.5px; line-height: 1.4; }
  .preset:hover { box-shadow: inset 0 0 0 1px var(--line-3); }
  .preset.on { box-shadow: inset 0 0 0 1.5px var(--purple), 0 0 0 3px rgba(191, 90, 242, .12); }
  .ask { display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 42px; border-radius: var(--r); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--purple); }
  .ask:focus-within { box-shadow: inset 0 0 0 1px var(--purple); }
  .ask input { flex: 1; border: 0; background: none; color: var(--text); font-size: 14px; outline: none; }
  .pf-h, .pf-row { display: flex; align-items: center; gap: 10px; }
  .songs { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 4px; }
  .song { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px; border-radius: var(--r-sm); background: var(--surface-2); }
  .song span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .open { border: 0; background: none; color: var(--accent); cursor: pointer; font-size: 12px; }
  .muted { color: var(--text-3); font-size: 12px; }
  .heard { display: flex; flex-wrap: wrap; gap: 4px; }
  .pf-tag { height: 22px; padding: 0 8px; display: inline-flex; align-items: center; border-radius: 20px; background: rgba(191, 90, 242, .12); color: var(--purple); font-size: 11.5px; }
  .pal { display: flex; gap: 4px; } .pal i { width: 28px; height: 14px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .12); }
  .plan { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .plan li { display: grid; grid-template-columns: 140px 28px 1fr; gap: 8px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 12.5px; }
  .plan .n { color: var(--text-3); font-variant-numeric: tabular-nums; text-align: right; }
  .plan span:last-child { color: var(--text-2); }
  .tip { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--r-sm); background: rgba(255, 159, 10, .08); color: var(--text); font-size: 12.5px; }
  .tip span { flex: 1; }
</style>
