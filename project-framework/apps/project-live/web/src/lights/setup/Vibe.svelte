<!-- Step 3, the vibe: say how it should feel in plain words; Project Live writes every song's lighting
     to its beats and sections (colour changes on the beat, punches on the kick, movers on the guitar). -->
<script lang="ts">
  import { Button, Icon, Pill } from '@project-framework/ui';
  import { DEFAULT_VIBE, G, openSong, send, songs, ui, VIBES } from '../store.svelte';
  let { next }: { next: () => void } = $props();

  const analysed = $derived(songs().filter(s => G().tl_songs[s.id]?.analysed));
  let picked = $state<string[]>([]);
  $effect(() => { if (!picked.length && analysed.length) picked = analysed.map(s => s.id); });
  const vibe = () => ui.vibe.trim() || DEFAULT_VIBE;
  function generate() { for (const id of picked) send('light_tl_generate', { song: id, vibe: vibe() }); }
</script>

<div class="pf-step">
  <div><h2>Describe the vibe</h2><p class="lead">Pick a starting point or write your own. It's read for colours (warm, ocean, red and gold…), energy (calm, party, aggressive), movement and strobes.</p></div>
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
</style>
