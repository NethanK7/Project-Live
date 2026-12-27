<!-- Step 4, the show: how the lights follow the band, then go. -->
<script lang="ts">
  import { Button, Fader, Pill, Segmented, Toggle } from '@project-framework/ui';
  import { G, send, ui } from '../store.svelte';

  const lit = $derived(Object.values(G().tl_songs).filter(s => s.clips).length);
  const routes = $derived(Object.values(G().outputs as Record<string, { protocol: string }>).filter(o => o.protocol !== 'off').length);
  const checks = $derived([
    [G().fixtures.length > 0, `${G().fixtures.length} fixtures patched`],
    [routes > 0, routes ? `${routes} universe${routes === 1 ? '' : 's'} sending` : 'No outputs: the 3D stage only'],
    [lit > 0, `${lit} song${lit === 1 ? '' : 's'} with lighting`],
  ] as [boolean, string][]);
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
    </div>
    <div class="pf-card">
      <h3>Ready?</h3>
      <ul>{#each checks as [ok, text] (text)}<li class={{ ok }}><span>{ok ? '✓' : '·'}</span>{text}</li>{/each}</ul>
      {#if !routes}<Pill tone="warn">Real lights need an output (step 1)</Pill>{/if}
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
  li { display: flex; gap: 10px; color: var(--text-2); }
  li span { width: 18px; text-align: center; color: var(--text-3); }
  li.ok { color: var(--text); }
  li.ok span { color: var(--pvw); }
</style>
