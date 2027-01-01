<!-- Step 4, the show: how the lights follow the band, then go. -->
<script lang="ts">
  import { Button, Fader, Pill, Segmented, Toggle } from '@project-framework/ui';
  import { fixAt, G, send, ui } from '../store.svelte';

  const checks = $derived(((G() as any).checks || []) as [string, string, string][]);
  const bad = $derived(checks.filter(c => c[0] === 'bad').length);
</script>

<div class="pf-step">
  <div><h2>Press play</h2><p class="lead">Open a song on the Show tab and press Play (Space): its lighting runs on the song's own beats. Launch looks live from Session, and the band's sound still drives the reactions.</p></div>
  <div class="grid">
    <div class="pf-card">
      <h3>During the show</h3>
      <label class="opt"><Toggle checked={G().follow} label="Song-section cues" onchange={on => send('light_set', { key: 'follow', value: on })} /><span><b>Cues on song sections</b><small>Songs without a timeline still change look on verse, chorus and bridge.</small></span></label>
      <div class="opt"><span class="lbl">Session launches on</span><Segmented size="xs" value={G().quantize} options={[['bar', '1 Bar'], ['beat', '1 Beat'], ['none', 'Now']]} onchange={v => send('light_set', { key: 'quantize', value: v })} /></div>
      <Fader label="Wild" value={G().reactive} color="var(--purple)" onchange={(v, d) => d && send('light_set', { key: 'reactive', value: v })} />
      <Fader label="Master" value={G().master} onchange={(v, d) => d && send('light_set', { key: 'master', value: v })} />
      <label class="opt sync"><span><b>Sync</b><small>If the lights land late on the real rig (DMX and fixtures take a moment), move them earlier. Positive = lights earlier.</small></span>
        <input type="range" min="-300" max="300" step="5" value={(G() as any).offset ?? 0} aria-label="Lighting sync offset in milliseconds" oninput={e => send('light_set', { key: 'offset', value: Number(e.currentTarget.value) })} />
        <output class="mono">{((G() as any).offset ?? 0) > 0 ? '+' : ''}{(G() as any).offset ?? 0} ms</output></label>
    </div>
    <div class="pf-card">
      <div class="pf-h"><h3>Pre-show check</h3><span class="grow"></span>
        {#if !checks.length}<Pill tone="ok">✓ Ready</Pill>{:else if bad}<Pill tone="live">{bad} to fix</Pill>{:else}<Pill tone="warn">{checks.length} to look at</Pill>{/if}</div>
      {#if checks.length}
        <ul>{#each checks as [level, text, where] (text)}<li class={level}><span class="dot"></span><span class="t">{text}</span>{#if where !== 'show'}<Button size="xs" variant="ghost" onclick={() => fixAt(where)}>Fix</Button>{/if}</li>{/each}</ul>
      {:else}<p class="muted">Lights patched and sending, every song in the set has its lighting, nothing is blacked out.</p>{/if}
      <Button variant="primary" size="lg" onclick={() => { ui.tab = 'show'; }}>Go to the show</Button>
    </div>
  </div>
</div>

<style>
  .grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; align-items: start; }
  .opt { display: flex; align-items: flex-start; gap: 12px; }
  .opt span { display: grid; gap: 2px; }
  .opt small { color: var(--text-3); font-size: 11.5px; }
  .lbl { color: var(--text-2); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  li { display: flex; align-items: center; gap: 10px; color: var(--text); font-size: 12.5px; min-height: 28px; }
  li .t { flex: 1; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--text-3); }
  li.bad .dot { background: var(--pgm); box-shadow: 0 0 6px var(--pgm); }
  li.warn .dot { background: var(--warn); }
  li.tip { color: var(--text-2); }
  .pf-h { display: flex; align-items: center; gap: 8px; }
  .muted { color: var(--text-2); font-size: 12.5px; }
  .sync { align-items: center; }
  .sync span { flex: 1; }
  .sync input { width: 160px; }
  .sync output { width: 64px; text-align: right; }
</style>
