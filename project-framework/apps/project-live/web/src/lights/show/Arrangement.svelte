<!-- Arrangement: one song's lighting on lanes, under its waveform, sections and stems.
     1 choose the audio · 2 Analyse (beats, sections, energy, stems) · 3 describe the vibe, Generate
     4 edit clips: drag to move, drag an edge to stretch, double-click a lane to add · 5 play, or follow the band -->
<script lang="ts">
  const ROLE: Record<string, string> = { front: 'Key light', wash: 'Wash', floor: 'Floor', movers: 'Movers', strobe: 'Hits' };
  import { Button, drag, Empty, Icon, Pill, Toggle } from '@project-framework/ui';
  import { app, pickFiles } from '/framework/core.js';
  import { mmss, prefs } from '/framework/kit.js';
  import { DEFAULT_VIBE, G, groupName, live, openSong, react, SECTION, send, songs, STEMS, timeline, ui, VIBES, type Clip, type Lane } from '../store.svelte';
  import AutoLane from './AutoLane.svelte';
  import ViewSwitch from './ViewSwitch.svelte';

  const NAME_W = 150;
  let showStems = $state(prefs.get('lights.stems', true));
  $effect(() => prefs.set('lights.stems', showStems));
  // the first time: the song whose lighting is playing, else the one open, else the band's, else the first.
  // After that the operator's pick wins; if another window opens a different song, ask for ours back once.
  let asked: string | null = null;
  $effect(() => {
    const g = G();
    if (!ui.song) openSong((g.tl_play.song as string) || (g.tl_open as string) || (live.S.live?.song as string) || songs()[0]?.id || null);
    else if (g.tl_open !== ui.song && asked !== ui.song) { asked = ui.song; send('light_tl_open', { song: ui.song }); }
  });
  const t = $derived(timeline());
  const s = $derived(ui.song ? app.song(ui.song) : null);
  const info = $derived(ui.song ? G().tl_songs[ui.song] || { analysed: false, clips: 0, audio: false } : null);
  const busy = $derived(!!ui.song && (G().analysing as string[]).includes(ui.song));
  const a = $derived(t?.analysis);
  const W = $derived(a ? Math.max(400, Math.ceil(a.duration * ui.zoom)) : 400);
  const play = $derived(G().tl_play);
  const mine = $derived(play.song === ui.song);
  const X = (sec: number) => sec * ui.zoom;

  // ---- audio here, and the playhead ----
  let audio = $state<HTMLAudioElement>();
  let head = $state(0);
  let raf = 0;
  function tick() {
    raf = requestAnimationFrame(tick);
    if (!t) return;
    let pos: number | null = audio && !audio.paused ? audio.currentTime : null;
    const L = live.lights.tl;
    if (pos == null && L && L[0] === ui.song) pos = L[1] + (L[2] ? (performance.now() - (live.lights.at || performance.now())) / 1000 : 0);
    head = pos ?? (mine ? (play.at as number) : 0);
  }
  $effect(() => { raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); });
  $effect(() => {                                     // while the song plays here, keep the engine on the audio's clock
    const id = setInterval(() => { if (audio && !audio.paused && ui.song) send('light_tl_play', { song: ui.song, at: audio.currentTime, playing: true }); }, 1000);
    return () => clearInterval(id);
  });
  function toggle() {
    if (!ui.song) return;
    if (mine && play.playing) { audio?.pause(); send('light_tl_play', { song: ui.song, at: audio && !audio.paused ? audio.currentTime : (play.at as number), playing: false }); return; }
    const at = mine ? (play.at as number) : 0;
    if (audio) { audio.currentTime = at; audio.play().catch(() => {}); }
    send('light_tl_play', { song: ui.song, at, playing: true });
  }
  function seek(at: number) {
    if (!ui.song) return;
    at = Math.max(0, at);
    if (audio) audio.currentTime = at;
    send('light_tl_play', { song: ui.song, at, playing: !!(audio && !audio.paused) });
  }
  const seekAt = (e: MouseEvent) => seek((e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left) / ui.zoom);

  // ---- clips ----
  function snap(x: number) {
    const beats = a?.beats || [];
    if (!ui.snap || !beats.length) return Math.max(0, x);
    let best = beats[0];
    for (const b of beats) if (Math.abs(b - x) < Math.abs(best - x)) best = b;
    return Math.abs(best - x) * ui.zoom < 12 ? best : Math.max(0, x);
  }
  let moving = $state<{ id: string; start: number; end: number } | null>(null);
  function clipDrag(ln: Lane, c: Clip) {
    let mode: 'l' | 'r' | 'move' = 'move';
    return {
      onStart: (e: PointerEvent) => {
        const el = e.target as HTMLElement;
        mode = el.classList.contains('hl') ? 'l' : el.classList.contains('hr') ? 'r' : 'move';
        ui.clip = { lane: ln.id, clip: c.id }; ui.stem = null;
      },
      onMove: (dx: number) => {
        const d = dx / ui.zoom;
        if (mode === 'move') { const st = snap(c.start + d); moving = { id: c.id, start: st, end: st + (c.end - c.start) }; }
        else if (mode === 'l') moving = { id: c.id, start: Math.min(snap(c.start + d), c.end - 0.1), end: c.end };
        else moving = { id: c.id, start: c.start, end: Math.max(snap(c.end + d), c.start + 0.1) };
      },
      onEnd: (moved: boolean) => {
        if (moved && moving) send('light_tl_clip', { song: ui.song!, lane: ln.id, clip: { ...c, start: moving.start, end: moving.end } });
        moving = null;
      },
    };
  }
  function addClip(ln: Lane, e: MouseEvent) {
    const at = snap((e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left) / ui.zoom), bpm = a?.bpm || 120;
    send('light_tl_clip', { song: ui.song!, lane: ln.id, clip: { start: at, end: at + 4 * 60 / bpm, colors: ['#1e56ff', '#7a2cff'], level: 0.8, kind: 'look' } });
  }
  const fill = (c: Clip) => c.kind === 'hit' ? '#ffffff' : c.colors.length > 1 ? `linear-gradient(90deg, ${c.colors.join(', ')})` : c.colors[0];

  // ---- drawing ----
  function wavePath(w: number[], width: number, h: number) {
    const n = w.length;
    const top = w.map((v, i) => `${(i / n * width).toFixed(1)},${(h / 2 - v * h / 2).toFixed(1)}`);
    const bot = w.map((v, i) => `${(i / n * width).toFixed(1)},${(h / 2 + v * h / 2).toFixed(1)}`).reverse();
    return [...top, ...bot].join(' ');
  }
  const energyPath = (e: number[], dur: number, width: number, h: number) => e.map((v, i) => `${(i * 0.25 / dur * width).toFixed(1)},${(h - v * h).toFixed(1)}`).join(' ');
  function generate() { const v = ui.vibe.trim() || t?.vibe || DEFAULT_VIBE; ui.vibe = v; send('light_tl_generate', { song: ui.song!, vibe: v }); }
  async function chooseAudio() { const p = await pickFiles('audio'); if (p[0] && ui.song) send('light_tl_audio', { song: ui.song, path: p[0] }); }

  function keys(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.key === ' ') { e.preventDefault(); toggle(); }
    if ((e.key === 'Backspace' || e.key === 'Delete') && ui.clip?.clip && ui.song) { send('light_tl_clip_delete', { song: ui.song, lane: ui.clip.lane, clip: ui.clip.clip }); ui.clip = { lane: ui.clip.lane }; }
  }
</script>

<div class="arr">
  <header class="head">
    <ViewSwitch />
    <h1>{s?.title || 'Pick a song'}</h1>
    {#if a?.bpm}<Pill>{Math.round(a.bpm)} BPM</Pill><Pill>{mmss(a.duration)}</Pill>{/if}
    {#if info?.clips}<Pill tone="ok">{info.clips} clips</Pill>{/if}
    <span class="grow"></span>
    {#if s}
      <Button icon="file" onclick={chooseAudio}>{info?.audio ? 'Change audio' : 'Choose audio'}</Button>
      <Button variant={a?.sections ? 'default' : 'primary'} disabled={busy || !(info?.audio)} onclick={() => send('light_tl_analyse', { song: ui.song! })}>
        {busy ? 'Analysing…' : a?.sections ? 'Re-analyse' : 'Analyse'}</Button>
    {/if}
  </header>

  {#if !s}
    <Empty icon="music" title="No songs yet" text="Add songs on the Lyrics page, then give each one its audio here." />
  {:else if !a?.sections}
    <Empty icon="wave" title={busy ? 'Listening to the song…' : 'Analyse this song'}
      text={info?.audio ? 'Project Live finds its beats, sections, energy and stems, then writes the lighting from your vibe.' : 'Choose the song’s audio file (MP3, WAV…), then Analyse.'} />
  {:else}
    <div class="pf-vibe">
      <div class="ask">
        <Icon name="sparkle" />
        <input class="prompt" placeholder={t?.vibe || DEFAULT_VIBE} bind:value={ui.vibe} onkeydown={e => e.key === 'Enter' && generate()} aria-label="Describe the vibe" />
        <Button variant="primary" icon="sparkle" onclick={generate}>Generate</Button>
      </div>
      <div class="pf-meta">
        <div class="presets">{#each VIBES as [name, text] (name)}<button type="button" class={['pf-chip', { on: ui.vibe === text }]} onclick={() => (ui.vibe = text)}>{name}</button>{/each}</div>
        <span class="grow"></span>
        {#if t?.parsed}<div class="pf-understood"><span>Understood</span>{#each t.parsed.palette as c (c)}<i style="background:{c}"></i>{/each}
        {#each t.parsed.understood as w (w)}<em>{w}</em>{:else}<em class="dim">defaults</em>{/each}</div>{/if}
      </div>
    </div>

    <div class="pf-transport">
      <Button size="sm" variant="ghost" icon="prev" label="To the start" onclick={() => seek(0)} />
      <Button size="sm" variant={mine && play.playing ? 'accent' : 'default'} icon={mine && play.playing ? 'pause' : 'play'} onclick={toggle}>
        {mine && play.playing ? 'Pause' : 'Play'}</Button>
      <span class="pf-tc"><b>{mmss(head)}</b> / {mmss(a.duration)}</span>
      <span class="grow"></span>
      <label class="opt"><Toggle checked={ui.snap} label="Snap to beats" onchange={on => (ui.snap = on)} />Snap</label>
      <label class="opt pf-zoom"><Icon name="search" /><input type="range" min="4" max="70" bind:value={ui.zoom} aria-label="Zoom" /></label>
      <audio bind:this={audio} src="/song-audio/{encodeURIComponent(ui.song || '')}" preload="auto"></audio>
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="pf-scroll" tabindex="0" onkeydown={keys} role="region" aria-label="Timeline">
      <div class="canvas" style="width:{W + NAME_W}px">
        <div class="pf-row ruler"><div class="pf-name"></div>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="pf-body" style="width:{W}px" onclick={seekAt}>{#each Array.from({ length: Math.ceil(a.duration / 10) + 1 }) as _, i (i)}<span style="left:{X(i * 10)}px">{mmss(i * 10)}</span>{/each}</div></div>
        <div class="pf-row song"><div class="pf-name"><b>Song</b><small>{a.sections.length} sections</small></div>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="pf-body" style="width:{W}px" onclick={seekAt}>
            {#each a.sections as sec (sec.start)}<div class="pf-sec" style="left:{X(sec.start)}px;width:{X(sec.end - sec.start)}px;--k:{SECTION[sec.kind]?.[1] || '#555'}"><b>{sec.name || SECTION[sec.kind]?.[0] || sec.kind}</b></div>{/each}
            <svg width={W} height="58" viewBox="0 0 {W} 58" preserveAspectRatio="none"><polygon points={wavePath(a.wave, W, 58)} class="pf-wf" /><polyline points={energyPath(a.energy, a.duration, W, 58)} class="pf-en" /></svg>
          </div></div>
        {#each t!.lanes as ln (ln.id)}
          <div class={['pf-row lane', { sel: ui.clip?.lane === ln.id && !ui.clip.clip }]}>
            <div class="lname"><button type="button" class="pf-name" onclick={() => { ui.clip = { lane: ln.id }; ui.stem = null; }}><b>{ln.name}</b><small>{ROLE[ln.role] ?? ln.role} · {ln.fixtures ? `${ln.fixtures.length} lights` : groupName(ln.group)}</small></button>
              <button type="button" class={['autobtn', { on: ui.autoOpen[ln.id], has: Object.keys((ln as any).auto || {}).length }]} title="Automation: curves for this lane"
                aria-pressed={!!ui.autoOpen[ln.id]} onclick={() => (ui.autoOpen = { ...ui.autoOpen, [ln.id]: !ui.autoOpen[ln.id] })}>⌁</button></div>
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="pf-body" style="width:{W}px" ondblclick={e => e.target === e.currentTarget && addClip(ln, e)}>
              {#each a.downbeats || [] as d, i (d)}<i class={['pf-bar', { four: i % 4 === 0 }]} style="left:{X(d)}px"></i>{/each}
              {#each ln.clips as c (c.id)}
                {const m = $derived(moving?.id === c.id ? moving : c)}
                <div class={[`pf-clip ${c.kind}`, { sel: ui.clip?.clip === c.id }]} style="left:{X(m.start)}px;width:{Math.max(4, (m.end - m.start) * ui.zoom)}px;--fill:{fill(c)};--lv:{c.level};--from:{c.from ?? c.level}"
                  title="{c.fx ? G().fx_types[c.fx as 'wave'] : c.kind === 'hit' ? 'Hit' : 'Look'} · {mmss(m.start)}–{mmss(m.end)}" {@attach drag(clipDrag(ln, c))}>
                  <i class="hl"></i>{#if c.kind !== 'hit'}<span>{c.fx ? G().fx_types[c.fx as 'wave'].split(' ')[0] : ''}{c.from != null ? ' ↗' : ''}</span>{/if}<i class="hr"></i>
                </div>
              {/each}
            </div>
          </div>
          {#if ui.autoOpen[ln.id]}<AutoLane lane={ln} song={ui.song!} {a} {W} zoom={ui.zoom} {head} />{/if}
        {/each}
        <div class="pf-row add"><div class="pf-name"><Button size="xs" variant="ghost" icon="plus" onclick={() => send('light_tl_lane', { song: ui.song!, fields: { name: 'Lane', role: 'wash' } })}>Lane</Button></div></div>
        {#if a.stems}
          <div class="pf-row stems-head"><button type="button" class="fold" onclick={() => (showStems = !showStems)} aria-expanded={showStems}>
            <b>{showStems ? '▾' : '▸'} The band</b><small>what the lights react to</small></button></div>
        {/if}
        {#if a.stems && showStems}{#each G().parts as p (p)}
          {const st = $derived(a.stems[p])}{const rule = $derived(react(p))}
          <div class={['pf-row stem', { muted: !rule.on, sel: ui.stem === p }]} style="--sc:{STEMS[p][1]}">
            <div class="pf-name"><button type="button" class="nm" onclick={() => { ui.stem = ui.stem === p ? null : p; ui.clip = null; }}>{STEMS[p][0]}</button>
              <i class="lvl" style="--v:{Math.min(1, live.lights.stems?.[p]?.[0] || 0)}"></i>
              <button type="button" class={['pf-mute', { off: !rule.on }]} title={rule.on ? 'Mute: the lights ignore it' : 'Unmute'} onclick={() => send('light_set', { key: 'react', value: { part: p, on: !rule.on } })}>{rule.on ? 'On' : 'Off'}</button></div>
            <div class="pf-body" style="width:{W}px"><svg width={W} height="26" viewBox="0 0 {W} 26" preserveAspectRatio="none">
              <polyline points="0,26 {st.level.map((v, i) => `${(i / Math.max(1, st.level.length - 1) * W).toFixed(1)},${(26 - v * 26).toFixed(1)}`).join(' ')} {W},26" class="pf-lv" />
              {#each st.hits as h (h)}<line x1={h / a.duration * W} x2={h / a.duration * W} y1="2" y2="26" />{/each}</svg></div>
          </div>
        {/each}{/if}
        <i class="pf-playhead" style="transform:translateX({NAME_W + head * ui.zoom}px)"></i>
      </div>
    </div>
  {/if}
</div>

<style>
  .arr { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  h1 { font-size: 15px; font-weight: 600; margin-left: 6px; }
  .pf-vibe { display: grid; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .presets { display: flex; gap: 6px; flex-wrap: wrap; }
  .pf-meta { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .pf-chip { height: 24px; padding: 0 10px; border: 0; border-radius: 20px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); cursor: pointer; font-size: 12px; }
  .pf-chip:hover { color: var(--text); box-shadow: inset 0 0 0 1px var(--line-3); }
  .pf-chip.on { background: var(--text); color: #000; box-shadow: none; }
  .ask { display: flex; align-items: center; gap: 8px; padding: 4px 4px 4px 12px; border-radius: var(--r); background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--line-2); color: var(--purple); }
  .ask:focus-within { box-shadow: inset 0 0 0 1px var(--purple), 0 0 0 3px rgba(191, 90, 242, .15); }
  .prompt { flex: 1; min-width: 0; height: 30px; border: 0; background: none; color: var(--text); font-size: 13px; }
  .prompt:focus { outline: none; }
  .pf-understood { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-3); }
  .pf-understood i { width: 12px; height: 12px; border-radius: 50%; }
  .pf-understood em { font-style: normal; padding: 1px 7px; border-radius: 10px; background: var(--surface-2); color: var(--text-2); }
  .pf-understood .dim { color: var(--text-3); }
  .pf-transport { display: flex; align-items: center; gap: 10px; padding: 6px 14px; border-bottom: 1px solid var(--line); background: var(--surface); }
  .pf-tc { font: 12px var(--mono); color: var(--text-3); font-variant-numeric: tabular-nums; }
  .pf-tc b { color: var(--text); font-weight: 600; }
  .opt { display: flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 12px; }
  .pf-zoom input { width: 90px; }
  .pf-scroll { flex: 1; min-height: 0; overflow: auto; outline: none; background: var(--bg); }
  .canvas { position: relative; min-height: 100%; }
  .pf-row { display: flex; border-bottom: 1px solid var(--line); }
  .pf-name { position: sticky; left: 0; z-index: 3; width: 150px; flex: none; display: flex; flex-direction: column; justify-content: center; gap: 1px; padding: 0 10px;
    background: var(--surface); border: 0; border-right: 1px solid var(--line); text-align: left; color: var(--text); }
  button.pf-name { cursor: pointer; }
  button.pf-name:hover { background: var(--surface-2); }
  .pf-name b, .pf-name small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .lname { position: sticky; left: 0; z-index: 3; display: flex; width: 150px; flex: none; background: var(--surface); border-right: 1px solid var(--line); }
  .lname .pf-name { position: static; width: auto; flex: 1; min-width: 0; border-right: 0; }
  .autobtn { width: 24px; border: 0; background: none; color: var(--text-3); cursor: pointer; font-size: 15px; }
  .autobtn:hover { color: var(--text); }
  .autobtn.has { color: #ff453a; }
  .autobtn.on { background: rgba(255, 69, 58, .14); color: #ff453a; }
  .pf-name small { color: var(--text-3); font-size: 10.5px; text-transform: capitalize; }
  .pf-body { position: relative; flex: none; }
  .ruler { height: 22px; position: sticky; top: 0; z-index: 4; background: var(--bg); }
  .ruler .pf-body span { position: absolute; top: 4px; font: 10px var(--mono); color: var(--text-3); padding-left: 4px; border-left: 1px solid var(--line-2); height: 18px; }
  .ruler .pf-body, .song .pf-body { cursor: text; }
  .song { height: 64px; }
  .pf-sec { position: absolute; top: 0; bottom: 0; border-left: 1px solid color-mix(in srgb, var(--k) 70%, transparent);
    background: linear-gradient(color-mix(in srgb, var(--k) 22%, transparent), color-mix(in srgb, var(--k) 6%, transparent)); }
  .pf-sec b { position: absolute; top: 3px; left: 6px; font-size: 10.5px; font-weight: 600; color: color-mix(in srgb, var(--k) 40%, white); }
  .song svg { position: absolute; left: 0; top: 4px; pointer-events: none; }
  .pf-wf { fill: rgba(255,255,255,.22); }
  .pf-en { fill: none; stroke: var(--yellow); stroke-width: 1.2; opacity: .55; }
  .stem { height: 26px; }
  .stem .pf-name { flex-direction: row; align-items: center; gap: 6px; }
  .stem .nm { flex: 1; border: 0; background: none; color: var(--text); text-align: left; cursor: pointer; padding: 0; font-size: 12px; }
  .stem.sel .pf-name { box-shadow: inset 2px 0 0 var(--sc); }
  .lvl { width: 28px; height: 4px; border-radius: 3px; background: var(--surface-3); position: relative; overflow: hidden; }
  .lvl::after { content: ''; position: absolute; inset: 0; background: var(--sc); transform-origin: left; transform: scaleX(var(--v)); transition: transform 90ms linear; }
  .pf-mute { height: 18px; padding: 0 6px; border: 0; border-radius: 4px; font-size: 10px; font-weight: 600; background: var(--sc); color: #000; cursor: pointer; }
  .pf-mute.off { background: var(--surface-3); color: var(--text-3); }
  .stem svg { position: absolute; top: 2px; left: 0; }
  .pf-lv { fill: color-mix(in srgb, var(--sc) 30%, transparent); stroke: var(--sc); stroke-width: 1; }
  .stem line { stroke: var(--sc); stroke-width: 1; opacity: .55; }
  .stem.muted { opacity: .4; }
  .lane { height: 52px; }
  .lane.sel .pf-name { background: var(--surface-2); box-shadow: inset 2px 0 0 var(--accent); }
  .pf-bar { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(255,255,255,.035); pointer-events: none; }
  .pf-bar.four { background: rgba(255,255,255,.08); }
  .pf-clip { position: absolute; top: 5px; bottom: 5px; border-radius: 5px; overflow: hidden; cursor: grab; touch-action: none;
    background: #0d0d10; box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
  .pf-clip::before { content: ''; position: absolute; inset: 0; background: var(--fill); opacity: .92;
    clip-path: polygon(0 calc((1 - var(--from)) * 100%), 100% calc((1 - var(--lv)) * 100%), 100% 100%, 0 100%); }
  .pf-clip::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgba(255,255,255,.18), transparent 45%); pointer-events: none; }
  .pf-clip span { position: relative; z-index: 1; display: block; padding: 3px 7px; font-size: 10.5px; font-weight: 600; color: rgba(255,255,255,.92); text-shadow: 0 1px 2px rgba(0,0,0,.7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pf-clip.hit { top: 12px; bottom: 12px; border-radius: 3px; }
  .pf-clip.sel { box-shadow: 0 0 0 2px #fff, 0 4px 14px rgba(0,0,0,.5); z-index: 2; }
  .pf-clip:active { cursor: grabbing; }
  .hl, .hr { position: absolute; top: 0; bottom: 0; width: 7px; z-index: 2; cursor: ew-resize; }
  .hl { left: 0; } .hr { right: 0; }
  .add { height: 36px; }
  .stems-head { height: 30px; background: var(--surface); }
  .fold { position: sticky; left: 0; display: flex; align-items: center; gap: 10px; padding: 0 10px; border: 0; background: none; color: var(--text); cursor: pointer; font-size: 12px; }
  .fold small { color: var(--text-3); font-size: 10.5px; }
  .add .pf-name { background: none; border: 0; }
  .pf-playhead { position: absolute; top: 0; bottom: 0; left: 0; width: 1px; background: #fff; box-shadow: 0 0 8px rgba(255,255,255,.8); pointer-events: none; z-index: 5; }
</style>
