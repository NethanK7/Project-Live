<!-- Lights › Show: everything for while the band plays.
     left    the rig and the songs        centre  the stage in 3D over the song (Arrangement) or the looks (Session)
     right   whatever is selected: a clip or lane, a part of the band, fixtures (the programmer), else an overview -->
<script lang="ts">
  import { drag, Icon, Panel, Pill } from '@project-framework/ui';
  import { prefs } from '/framework/kit.js';
  import { G, live, openSong, songs, ui } from '../store.svelte';
  import ClipInspector from '../inspect/ClipInspector.svelte';
  import Overview from '../inspect/Overview.svelte';
  import Programmer from '../inspect/Programmer.svelte';
  import StemInspector from '../inspect/StemInspector.svelte';
  import Arrangement from './Arrangement.svelte';
  import Session from './Session.svelte';
  import Plan2D from './Plan2D.svelte';
  import Stage3D from './Stage3D.svelte';
  import StageBar from './StageBar.svelte';

  let split = $state(prefs.get('lights.split', 0.46));          // the stage's share of the centre's height
  let centre: HTMLDivElement;
  let s0 = 0;
  const lit = $derived(Object.values(G().status as Record<string, string>).filter(s => s === '').length);
  const routes = $derived(Object.values(G().outputs as Record<string, { protocol: string }>).filter(o => o.protocol !== 'off').length);
</script>

<div class="show">
  <aside class="pf-left">
    <Panel title="Rig">
      <div class="pf-rig"><b>{G().fixtures.length}</b><span>fixtures</span><span class="grow"></span>
        {#if routes}<Pill tone={lit === routes ? 'ok' : 'warn'}>{lit === routes ? '● Connected' : 'Check outputs'}</Pill>{:else}<Pill>Preview only</Pill>{/if}</div>
      {#if G().groups.length}<div class="groups">{#each G().groups as g (g.id)}<button type="button" class="pf-chip" onclick={() => (ui.sel = [...g.fixtures])}>{g.name} · {g.fixtures.length}</button>{/each}</div>{/if}
    </Panel>
    <Panel title="Songs" flush>
      <ul class="songs">
        {#each songs() as s (s.id)}
          {const info = $derived(G().tl_songs[s.id])}
          <li><button class={{ sel: ui.song === s.id }} type="button" onclick={() => openSong(s.id)}>
            <Icon name="music" /><span class="pf-t">{s.title}</span>
            {#if live.S.live?.song === s.id}<i class="live" title="The band is playing it"></i>{/if}
            {#if info?.clips}<Pill tone="ok">{info.clips}</Pill>{:else if info?.analysed}<Pill>Analysed</Pill>{:else if info?.audio}<span class="dim"><Icon name="wave" /></span>{/if}
          </button></li>
        {:else}<li class="hint">No songs yet</li>{/each}
      </ul>
    </Panel>
  </aside>

  <div class="centre" bind:this={centre} style="--split:{split}">
    <div class={['stage', ui.look]}>
      {#if ui.look !== 'plan'}<div class="pane"><Stage3D /></div>{/if}
      {#if ui.look !== '3d'}<div class="pane"><Plan2D /></div>{/if}
      <StageBar />
    </div>
    <div class="handle" role="separator" aria-orientation="horizontal" aria-label="Resize the stage"
      {@attach drag({ onStart: () => { s0 = split; }, onMove: (_x, dy) => { split = Math.min(0.8, Math.max(0.18, s0 + dy / centre.clientHeight)); }, onEnd: () => prefs.set('lights.split', split) })}></div>
    <div class="lower">{#if ui.view === 'session'}<Session />{:else}<Arrangement />{/if}</div>
  </div>

  <aside class="right">
    {#if ui.clip}<ClipInspector />{:else if ui.stem}<StemInspector />{:else if ui.sel.length}<Programmer />{:else}<Overview /><Programmer />{/if}
  </aside>
</div>

<style>
  .show { display: grid; grid-template-columns: clamp(170px, 18vw, 224px) minmax(0, 1fr) clamp(230px, 24vw, 300px); height: 100%; min-height: 0; }
  .pf-left, .right { min-height: 0; overflow: auto; background: var(--surface); }
  .pf-left { border-right: 1px solid var(--line); }
  .right { border-left: 1px solid var(--line); }
  .pf-rig { display: flex; align-items: baseline; gap: 6px; }
  .pf-rig b { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .pf-rig span { color: var(--text-2); }
  .groups { display: flex; gap: 4px; flex-wrap: wrap; }
  .pf-chip { height: 22px; padding: 0 8px; border: 0; border-radius: 20px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); cursor: pointer; font-size: 11.5px; }
  .pf-chip:hover { color: var(--text); }
  .songs { list-style: none; margin: 0; padding: 0 6px 8px; }
  .songs button { display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: none; color: var(--text-2); cursor: pointer; text-align: left; }
  .songs button:hover { background: var(--surface-2); color: var(--text); }
  .songs button.sel { background: var(--surface-3); color: var(--text); box-shadow: inset 0 0 0 1px var(--line-3); }
  .pf-t { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .live { width: 7px; height: 7px; border-radius: 50%; background: var(--pgm); box-shadow: 0 0 6px var(--pgm); flex: none; }
  .dim { color: var(--text-3); display: flex; }
  .hint { color: var(--text-3); font-size: 12px; padding: 8px; }
  .centre { display: grid; grid-template-rows: calc(var(--split) * 100%) 6px minmax(0, 1fr); min-height: 0; min-width: 0; }
  .stage { position: relative; overflow: hidden; display: grid; }
  .stage.both { grid-template-columns: 1fr 1fr; gap: 1px; background: var(--line); }
  .pane { position: relative; min-width: 0; overflow: hidden; }
  .handle { cursor: row-resize; background: var(--line); touch-action: none; position: relative; }
  .handle::after { content: ''; position: absolute; left: 50%; top: 2px; width: 36px; height: 2px; margin-left: -18px; border-radius: 2px; background: var(--line-3); }
  .handle:hover { background: var(--line-2); }
  .lower { min-height: 0; overflow: hidden; }
</style>
