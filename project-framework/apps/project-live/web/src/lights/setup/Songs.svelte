<!-- Step 2, songs: give each song its audio, then Analyse (beats, sections, energy and stems). -->
<script lang="ts">
  import { Button, Empty, Pill } from '@project-framework/ui';
  import { pickFiles } from '/framework/core.js';
  import { G, send, songs } from '../store.svelte';
  let { next }: { next: () => void } = $props();

  const rows = $derived(songs().map(s => ({ s, info: G().tl_songs[s.id] || { analysed: false, clips: 0, audio: false }, busy: (G().analysing as string[]).includes(s.id) })));
  const ready = $derived(rows.filter(r => r.info.audio && !r.info.analysed && !r.busy));
  async function choose(id: string) { const p = await pickFiles('audio'); if (p[0]) send('light_tl_audio', { song: id, path: p[0] }); }
</script>

<div class="pf-step">
  <div><h2>Drop in your songs</h2><p class="lead">Each song needs its recording once (an MP3 or WAV of the track). Analyse finds its beats, sections, energy and each part of the band.</p></div>
  {#if rows.length}
    <div class="pf-card">
      <div class="pf-h"><h3>{rows.length} songs</h3><span class="grow"></span>
        <Button size="sm" disabled={!ready.length} onclick={() => ready.forEach(r => send('light_tl_analyse', { song: r.s.id }))}>Analyse {ready.length || ''} ready</Button></div>
      <table><thead><tr><th>Song</th><th>Audio</th><th>Analysis</th><th>Lighting</th></tr></thead><tbody>
        {#each rows as { s, info, busy } (s.id)}
          <tr><td>{s.title}</td>
            <td>{#if info.audio}<Pill tone="ok">✓ Audio</Pill> <Button size="xs" variant="ghost" onclick={() => choose(s.id)}>Change</Button>
              {:else}<Button size="xs" icon="file" onclick={() => choose(s.id)}>Choose audio</Button>{/if}</td>
            <td>{#if busy}<Pill tone="accent">Analysing…</Pill>{:else if info.analysed}<Pill tone="ok">✓ Analysed</Pill>
              {:else}<Button size="xs" disabled={!info.audio} onclick={() => send('light_tl_analyse', { song: s.id })}>Analyse</Button>{/if}</td>
            <td>{#if info.clips}<Pill tone="ok">{info.clips} clips</Pill>{:else}<span class="muted">—</span>{/if}</td></tr>
        {/each}
      </tbody></table>
    </div>
  {:else}
    <Empty icon="music" title="No songs in the library" text="Add songs on the Lyrics page first (import or type them), then come back here." />
  {/if}
  <div class="pf-next"><Button variant="primary" size="md" disabled={!rows.some(r => r.info.analysed)} onclick={next}>Next: the vibe →</Button></div>
</div>

<style>
  .pf-h { display: flex; align-items: center; gap: 8px; }
  .muted { color: var(--text-3); }
</style>
