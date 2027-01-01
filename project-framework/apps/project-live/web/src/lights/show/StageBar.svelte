<!-- Over the stage: what is playing, the camera, how wild the lights react, and the big buttons. -->
<script lang="ts">
  import { Button, Knob, Pill, Segmented } from '@project-framework/ui';
  import { app } from '/framework/core.js';
  import { G, isAllOff, live, send, toggleAllOff, ui } from '../store.svelte';
  import RoomLights from './RoomLights.svelte';

  const play = $derived(G().tl_play);
  const song = $derived(app.song((play.song as string) || (live.S.live?.song as string))?.title || 'No song');
  const beat = $derived(live.lights.beat ?? 0);
  const bpm = $derived(Math.round(live.lights.bpm ?? G().bpm));

  function keys(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'v' && ui.look !== 'plan') { ui.fly = !ui.fly; return; }
    if (ui.fly) return;
    if (k === 't') send('light_tap', {});
    else if (k === 'b') send('light_set', { key: 'blackout', value: !G().blackout });
    else if (k === 'm') send('light_set', { key: 'listen', value: G().listen === false });
  }
</script>

<svelte:window onkeydown={keys} />

<div class="pf-bar top">
  <div class="pf-now"><b>{song}</b>
    {#if play.playing}<Pill tone="accent">▶ Playing</Pill>{/if}
    {#if G().blackout}<Pill tone="live">Blackout</Pill>{/if}
  </div>
  <span class="grow"></span>
  <Segmented size="xs" label="View" value={ui.look} onchange={v => (ui.look = v as typeof ui.look)} options={[['3d', '3D'], ['plan', 'Plan'], ['both', 'Both']]} />
  {#if ui.look !== 'plan'}
    <RoomLights />
    <Button size="sm" active={ui.fly} title="Free camera: fly anywhere (V)" onclick={() => (ui.fly = !ui.fly)}>Fly</Button>
    <Segmented size="xs" label="Camera" value={ui.camera} onchange={v => (ui.camera = v)}
      options={[['front', 'Front'], ['wide', 'House'], ['foh', 'FOH'], ['side', 'Side'], ['top', 'Top'], ['stage', 'Band']]} />
  {/if}
</div>
<div class="pf-bar bottom">
  <Knob size={34} label="Wild" value={G().reactive} reset={0.5} color="var(--purple)" onchange={(v) => send('light_set', { key: 'reactive', value: v })} />
  <Knob size={34} label="Master" value={G().master} reset={1} color="var(--text)" onchange={(v) => send('light_set', { key: 'master', value: v })} />
  <Button size="sm" variant={G().listen === false ? 'danger' : 'default'} title="Kill switch for live mic / beat detection (M)" onclick={() => send('light_set', { key: 'listen', value: G().listen === false })}>{G().listen === false ? 'Beat muted' : 'Beat mic'}</Button>
  <span class="grow"></span>
  <Button size="sm" icon="edit" title="Plan the stage: parts, LED walls, where every fixture hangs" onclick={() => (ui.tab = 'stage')}>Design stage</Button>
  {#if ui.look !== 'plan'}<Segmented size="xs" label="Render quality" value={ui.quality} onchange={v => (ui.quality = v)} options={[['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} />{/if}
  <Button size="sm" variant={isAllOff() ? 'danger' : 'default'} title="Turn off all lights (stage fixtures and room lights)" onclick={toggleAllOff}>{isAllOff() ? 'Lights on' : 'All off'}</Button>
  <Button size="sm" variant={G().blackout ? 'danger' : 'default'} title="Blackout stage fixtures (B)" onclick={() => send('light_set', { key: 'blackout', value: !G().blackout })}>{G().blackout ? 'Blackout on' : 'Blackout'}</Button>
  <Button size="sm" title="Hit every light (at most 3 a second)" onclick={() => send('light_set', { key: 'flash', value: true })}>Flash</Button>
  <button type="button" class="tap" title="Tap on the beat (T)" onclick={() => send('light_tap', {})}>
    <span class="dots">{#each [0, 1, 2, 3] as k (k)}<i class={{ on: Math.floor(beat) % 4 === k && beat % 1 < 0.35 }}></i>{/each}</span><b>{bpm}</b><small>BPM</small>
  </button>
</div>

<style>
  .pf-bar { position: absolute; left: 0; right: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 12px; pointer-events: none; z-index: 4; }
  .pf-bar > :global(:not(.grow)) { pointer-events: auto; }
  .pf-bar > :global(.grow) { pointer-events: none; min-width: 0; }
  .top { top: 0; background: linear-gradient(rgba(0,0,0,.65), transparent); }
  .bottom { bottom: 0; background: linear-gradient(transparent, rgba(0,0,0,.7)); align-items: flex-end; }
  .pf-now { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .tap { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; border-radius: var(--r-sm); cursor: pointer;
    background: rgba(255,255,255,.06); box-shadow: inset 0 0 0 1px var(--line-3); backdrop-filter: blur(8px); }
  .tap b { font: 600 13px var(--mono); font-variant-numeric: tabular-nums; }
  .tap small { color: var(--text-3); font-size: 10px; }
  .dots { display: flex; gap: 3px; }
  .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--surface-3); transition: background 60ms; }
  .dots i.on { background: var(--pgm); box-shadow: 0 0 6px var(--pgm); }
  .dots i.on:first-child { background: var(--yellow); box-shadow: 0 0 6px var(--yellow); }
</style>
