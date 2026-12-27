<!-- Lights › Stage: a 3D planner for the show. Build the room from a preset or from parts (drag them in
     from the Library), hang and aim fixtures, set LED walls and screens, and preview looks on it.
     Q select · W move · E rotate · R scale · F focus · Delete · ⌘D duplicate · ⌘Z / ⇧⌘Z undo, redo -->
<script lang="ts">
  import { Button, ColorDot, Fader, Icon, Panel, Prop, Segmented, Select, Tabs } from '@project-framework/ui';
  import { footprint, G, kindOf, live, profiles, send, ui } from '../store.svelte';
  import { hang, NAMES, obj, PRESETS, SIZES, type ObjType, type Stage, type StageObj } from '../stage3d/presets';
  import { defaultPos, toPlot, type Moved } from '../stage3d/rig3d';
  import Stage3D from '../show/Stage3D.svelte';
  import Num from './Num.svelte';
  import { alongTruss, COMBOS, POSITIONS, snapToTruss, type Rig } from '../stage3d/positions';
  import RoomLights from '../show/RoomLights.svelte';

  const stage = $derived(G().stage as unknown as Stage);
  const sel = $derived(ui.design);
  const selObj = $derived(sel?.kind === 'object' ? stage.objects.find(o => o.id === sel.id) : undefined);
  const selFix = $derived(sel?.kind === 'fixture' ? G().fixtures.find(f => f.id === sel.id) : undefined);
  const fpos = (f: any) => (f.pos ?? defaultPos({ ...f, model: profiles()[f.profile]?.model }, stage)) as [number, number, number];
  let view: Stage3D;
  let side = $state<'library' | 'scene'>('library');

  // ---- undo: every change remembers how to put things back ----
  type Step = { stage?: Stage; fixtures?: { id: number; pos: number[] | null; rot: number[] | null; x: number; y: number }[] };
  let undo = $state<Step[]>([]), redo = $state<Step[]>([]);
  const snapFix = (ids: number[]) => G().fixtures.filter(f => ids.includes(f.id)).map(f => ({ id: f.id, pos: (f as any).pos ?? null, rot: (f as any).rot ?? null, x: f.x, y: f.y }));
  function apply(s: Step) {
    if (s.stage) send('light_stage', { stage: s.stage });
    for (const f of s.fixtures || []) send('light_fixture', { id: f.id, fields: { pos: f.pos, rot: f.rot, x: f.x, y: f.y } });
  }
  const remember = (s: Step) => { undo = [...undo.slice(-99), s]; redo = []; };
  function back(from: Step[], to: Step[]) {
    const s = from.pop(); if (!s) return;
    to.push({ stage: s.stage ? $state.snapshot(stage) : undefined, fixtures: s.fixtures ? snapFix(s.fixtures.map(f => f.id)) : undefined });
    apply(s);
  }
  function saveStage(next: Stage) { remember({ stage: $state.snapshot(stage) }); send('light_stage', { stage: next }); }
  const patchObj = (id: string, p: Partial<StageObj>) => saveStage({ ...stage, objects: stage.objects.map(o => o.id === id ? { ...o, ...p } : o) });
  function placeFixture(id: number, pos: [number, number, number], rot: [number, number] | null) {
    remember({ fixtures: snapFix([id]) });
    send('light_fixture', { id, fields: { pos, ...(rot ? { rot } : {}), ...toPlot(pos, stage) } });
  }
  function moved(m: Moved) {
    if (m.kind === 'fixture') return placeFixture(Number(m.id), ui.snapTruss ? snapToTruss(m.pos, stage) ?? m.pos : m.pos, m.rot);
    const o = stage.objects.find(q => q.id === m.id); if (!o) return;
    const [sx, sy, sz] = m.scale, r2 = (v: number) => Math.round(v * 100) / 100;
    patchObj(o.id, { x: m.pos[0], y: m.pos[1], z: m.pos[2], ry: m.rot[1], w: r2(o.w * sx), h: r2(o.h * sy), d: r2(o.d * (o.type === 'ring' ? sx : sz)) });
  }

  // ---- adding: click a card (centre stage) or drag it onto the stage ----
  const LIFTED: Partial<Record<ObjType, number>> = { truss: 5, ring: 5.5 };
  function addObject(type: ObjType, at?: [number, number, number]) {
    const [x, y, z] = at ?? [0, stage.deck, type === 'led' || type === 'screen' || type === 'flat' ? -stage.depth / 2 + 0.3 : 0];
    const o = obj(type, x, LIFTED[type] ? stage.deck + LIFTED[type]! : type === 'led' || type === 'screen' ? y + 1 : y, z);
    saveStage({ ...stage, objects: [...stage.objects, o] });
    ui.design = { kind: 'object', id: o.id }; side = 'scene';
  }
  function addFixture(profile: string, at?: [number, number, number]) {
    const id = Math.max(0, ...G().fixtures.map(f => f.id)) + 1;       // the engine numbers new fixtures after the last one
    send('light_patch', { profile, count: 1, universe: 1 });
    if (at) {
      const top = Math.max(stage.deck + 4.5, ...stage.objects.filter(o => o.type === 'truss' || o.type === 'ring').map(o => o.y));
      const pos: [number, number, number] = [at[0], top - 0.35, at[2]];
      send('light_fixture', { id, fields: { pos, ...toPlot(pos, stage) } });
    }
    ui.design = { kind: 'fixture', id };
  }
  function dropped(what: string, at: [number, number, number]) {
    const [kind, v] = what.split(':');
    if (kind === 'object') addObject(v as ObjType, at); else if (kind === 'fixture') addFixture(v, at);
  }
  const dragData = (what: string) => (e: DragEvent) => { e.dataTransfer!.setData('text/x-stage', what); e.dataTransfer!.effectAllowed = 'copy'; };

  /** Patch fixtures and put each where it belongs (the engine numbers them after the last one). */
  function patchAt(list: { profile: string; pos: [number, number, number]; rot: [number, number] | null }[], group?: string) {
    let id = Math.max(0, ...G().fixtures.map(f => f.id));
    for (const f of list) {
      send('light_patch', { profile: f.profile, count: 1, universe: 1, group: group ?? null });
      send('light_fixture', { id: ++id, fields: { pos: f.pos, rot: f.rot, ...toPlot(f.pos, stage) } });
    }
    return id;
  }
  function applyRig(r: Rig) {
    if (r.objects.length) saveStage({ ...stage, objects: [...stage.objects, ...r.objects] });
    const last = patchAt(r.fixtures, r.group);
    ui.design = { kind: 'fixture', id: last };
  }
  let hangType = $state('zoomwash'), hangCount = $state(6);
  function hangOn(t: StageObj) {
    const mover = profiles()[hangType]?.kind === 'mover';
    patchAt(alongTruss(t, hangCount, mover ? 0.45 : 0.35).map(pos => ({ profile: hangType, pos, rot: null })), t.name);
  }
  const onTruss = (t: StageObj) => G().fixtures.filter(f => { const p = (f as any).pos as number[] | null; if (!p) return false;
    const q = snapToTruss(p as [number, number, number], { ...stage, objects: [t] }); return q && Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.3; });
  function spread(t: StageObj) {
    const fx = onTruss(t).sort((a, b) => (a as any).pos[0] - (b as any).pos[0]);
    if (!fx.length) return;
    remember({ fixtures: snapFix(fx.map(f => f.id)) });
    alongTruss(t, fx.length).forEach((pos, i) => send('light_fixture', { id: fx[i].id, fields: { pos: [pos[0], (fx[i] as any).pos[1], pos[2]], ...toPlot(pos, stage) } }));
  }
  function mirror() {
    if (selObj) {
      const o: StageObj = { ...selObj, id: obj(selObj.type, 0, 0, 0).id, x: -selObj.x, ry: -selObj.ry, name: selObj.name.replace(/left|right/i, m => (m.toLowerCase() === 'left' ? 'right' : 'left')) };
      saveStage({ ...stage, objects: [...stage.objects, o] }); ui.design = { kind: 'object', id: o.id };
    } else if (selFix) {
      const p = fpos(selFix), r = ((selFix as any).rot ?? null) as number[] | null;
      ui.design = { kind: 'fixture', id: patchAt([{ profile: selFix.profile, pos: [-p[0], p[1], p[2]], rot: r ? [r[0], -r[1]] : null }]) };
    }
  }
  function remove() { if (selObj) { saveStage({ ...stage, objects: stage.objects.filter(o => o.id !== selObj.id) }); ui.design = null; } }
  function duplicate() {
    if (!selObj) return;
    const o: StageObj = { ...selObj, id: obj(selObj.type, 0, 0, 0).id, x: selObj.x + (selObj.type === 'truss' ? 0 : 1), z: selObj.z + (selObj.type === 'truss' ? 1.5 : 0) };
    saveStage({ ...stage, objects: [...stage.objects, o] });
    ui.design = { kind: 'object', id: o.id };
  }
  function preset(id: string) {
    const st = PRESETS[id].make();
    remember({ stage: $state.snapshot(stage), fixtures: snapFix(G().fixtures.map(f => f.id)) });
    send('light_stage', { stage: st }); hangAll(st, false); ui.design = null;
  }
  function hangAll(st: Stage = stage, rec = true) {
    const spots = hang(st, G().fixtures.map(f => ({ id: f.id, kind: kindOf(f) })));
    if (rec) remember({ fixtures: snapFix([...spots.keys()]) });
    for (const [id, pos] of spots) send('light_fixture', { id, fields: { pos, rot: null, ...toPlot(pos, st) } });
  }
  let testing = $state<number | null>(null);
  function test(id: number) {
    testing = id;
    send('light_prog', { fixtures: [id], values: { dim: 1, hex: '#ffffff' } });
    setTimeout(() => { send('light_clear', {}); testing = null; }, 1200);
  }

  function keys(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) back(redo, undo); else back(undo, redo); }
    else if (mod && k === 'd') { e.preventDefault(); duplicate(); }
    else if (mod) return;
    else if (k === 'v') ui.fly = !ui.fly;
    else if (ui.fly) return;                         // flying: the keys move the camera
    else if (k === 'q') ui.gizmo = 'select'; else if (k === 'w') ui.gizmo = 'translate'; else if (k === 'e') ui.gizmo = 'rotate'; else if (k === 'r') ui.gizmo = 'scale';
    else if (k === 'f') view?.focus();
    else if (k === 'm' && (selObj || selFix)) mirror();
    else if (e.key === 'Escape') ui.design = null;
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selObj) { e.preventDefault(); remove(); }
  }

  const FLOORS: [string, string][] = [['gloss', 'Black gloss'], ['blackdeck', 'Black stage deck'], ['wood', 'Oak planks'], ['concrete', 'Concrete'], ['rubber', 'Rubber tiles']];
  const WALLS: [string, string][] = [['curtain', 'Curtain'], ['black', 'Black drape'], ['brick', 'Brick'], ['plaster', 'Plaster'], ['led', 'LED wall']];
  const SHAPES: [string, string][] = [['end', 'End'], ['thrust', 'Thrust'], ['round', 'Round'], ['tstage', 'T + catwalk']];
  const SECTIONS: [string, ObjType[]][] = [['Structure', ['truss', 'ring', 'tower', 'riser', 'steps', 'column', 'flat']], ['Video', ['led', 'screen']],
    ['Band & DJ', ['drums', 'amp', 'bassamp', 'acoustic', 'electric', 'lespaul', 'bass', 'keys', 'synth', 'piano', 'dj', 'mic', 'wedge', 'speaker']]];
  const GLYPH: Record<string, string> = { truss: '⊞', ring: '◯', tower: '▥', led: '▦', screen: '▭', riser: '▬', steps: '◢', column: '▮', flat: '▯', drums: '◎', keys: '▤',
    synth: '▥', piano: '♪', amp: '◫', bassamp: '◰', guitar: '♫', acoustic: '♬', electric: '⚡', lespaul: '♩', bass: '♭', mic: '⍑', wedge: '◺', dj: '◉', speaker: '◘', person: '⍑' };
  const KIND: Record<string, [string, string]> = { mover: ['Moving heads', '◉'], par: ['Pars, bars & lasers', '●'], strobe: ['Strobes & blinders', '✦'], dimmer: ['Theatre lanterns', '◐'], fx: ['Effects', '☁'] };
  const MODEL_ICON: Record<string, string> = { wash: '◉', spot: '◎', beam: '│', par: '●', bar: '▬', blinder: '◍', strobe: '✦', fresnel: '◐', laser: '⟋', fx: '☁' };
  const fixtureTypes = $derived.by(() => {                // the fixture library, by kind (movers first)
    const by: Record<string, any[]> = {};
    for (const p of [...G().builtin, ...(G().profiles as any[])]) (by[p.kind] ||= []).push(p);
    return Object.entries(by).sort(([a], [b]) => Object.keys(KIND).indexOf(a) - Object.keys(KIND).indexOf(b));
  });
  const SWATCH = ['#111114', '#2a2a30', '#b8bcc4', '#f2f2f2', '#5a0f14', '#20140e', '#0e2a5a', '#7a2cff', '#c8102e', '#ffb000'];
  const main = $derived(G().cuelists[0]);
  const cur = $derived(G().playing[main.id as 'looks']?.index as number | null);
  const tools: ['select' | 'translate' | 'rotate' | 'scale', string, string][] = [['select', '⌖', 'Select (Q)'], ['translate', '✥', 'Move (W)'], ['rotate', '⟳', 'Rotate (E)'], ['scale', '⤡', 'Scale (R)']];
</script>

<svelte:window onkeydown={keys} />
<div class="designer">
  <aside class="pf-left">
    <Tabs value={side} tabs={[['library', 'Library'], ['scene', `Scene · ${stage.objects.length + G().fixtures.length}`]]} onchange={v => (side = v)} />
    <div class="pf-scroll">
      {#if side === 'library'}
        <section><h4>Start from</h4>
          <div class="presets">{#each Object.entries(PRESETS) as [id, p] (id)}
            <button type="button" class={['preset', { on: stage.preset === id }]} title={p.hint} onclick={() => preset(id)}><b>{p.title}</b><span>{p.hint}</span></button>{/each}</div>
        </section>
        <section><h4>Band & light combos</h4>
          <div class="presets">{#each Object.entries(COMBOS) as [id, p] (id)}
            <button type="button" class="preset" title={p.hint} onclick={() => applyRig(p.make(stage))}><b>{p.title}</b><span>{p.hint}</span></button>{/each}</div>
        </section>
        <section><h4>Lighting positions</h4>
          <div class="presets">{#each Object.entries(POSITIONS) as [id, p] (id)}
            <button type="button" class="preset" title={p.hint} onclick={() => applyRig(p.make(stage))}><b>{p.title}</b><span>{p.hint}</span></button>{/each}</div>
        </section>
        {#each SECTIONS as [title, types] (title)}
          <section><h4>{title}</h4>
            <div class="pf-cards">{#each types as t (t)}
              <button type="button" class="pf-card" draggable="true" ondragstart={dragData(`object:${t}`)} onclick={() => addObject(t)} title="Click to add, or drag onto the stage">
                <i>{GLYPH[t]}</i><span>{NAMES[t]}</span><small>{SIZES[t][0]}×{SIZES[t][1]} m</small></button>{/each}</div>
          </section>
        {/each}
        {#each fixtureTypes as [kind, list] (kind)}
          <section><h4>{KIND[kind]?.[0] || kind}</h4>
            <div class="rows">{#each list as p (p.id)}
              <button type="button" class="frow" draggable="true" ondragstart={dragData(`fixture:${p.id}`)} onclick={() => addFixture(p.id)} title="Click to add, or drag onto the stage">
                <i>{MODEL_ICON[p.model] || KIND[kind]?.[1] || '●'}</i><span>{p.name.split(' (')[0]}</span><small>{p.channels.length} ch</small></button>{/each}</div>
          </section>
        {/each}
        <section><Button onclick={() => hangAll()}>Hang every fixture on the trusses</Button></section>
      {:else}
        <ul class="tree">
          <li class="head">Stage parts</li>
          {#each stage.objects as o (o.id)}<li><button type="button" class={{ on: sel?.id === o.id }} onclick={() => (ui.design = { kind: 'object', id: o.id })}><i>{GLYPH[o.type]}</i>{o.name}<small>{NAMES[o.type]}</small></button></li>{/each}
          <li class="head">Fixtures</li>
          {#each G().fixtures as f (f.id)}<li><button type="button" class={{ on: sel?.id === f.id }} onclick={() => (ui.design = { kind: 'fixture', id: f.id })}><i class="fx">{KIND[kindOf(f)]?.[1] || '●'}</i>{f.name}<small>{(f as any).pos ? `U${f.universe}.${f.address}` : 'not placed'}</small></button></li>{/each}
        </ul>
      {/if}
    </div>
  </aside>

  <div class="view">
    <Stage3D bind:this={view} mode="design" onmove={moved} ondrop={dropped} />
    <div class="pf-bar">
      <div class="tools" role="toolbar" aria-label="Tools">{#each tools as [t, g, title] (t)}<button type="button" class={{ on: ui.gizmo === t }} {title} aria-label={title} aria-pressed={ui.gizmo === t} onclick={() => (ui.gizmo = t)}>{g}</button>{/each}</div>
      <div class="tools"><button type="button" title="Undo (⌘Z)" aria-label="Undo" disabled={!undo.length} onclick={() => back(undo, redo)}>↶</button><button type="button" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!redo.length} onclick={() => back(redo, undo)}>↷</button></div>
      <div class="tools"><button type="button" class={{ on: ui.grid }} title="Grid (1 m)" aria-label="Grid" aria-pressed={ui.grid} onclick={() => (ui.grid = !ui.grid)}>#</button><button type="button" class={{ on: ui.snapTruss }} title="Snap fixtures onto trusses" aria-label="Snap to trusses" aria-pressed={ui.snapTruss} onclick={() => (ui.snapTruss = !ui.snapTruss)}>⊓</button><button type="button" title="Focus the selection (F)" aria-label="Focus" disabled={!sel} onclick={() => view?.focus()}>◎</button></div>
      <div class="tools"><button type="button" class={{ on: ui.fly }} title="Free camera: fly anywhere (V)" aria-label="Free camera" aria-pressed={ui.fly} onclick={() => (ui.fly = !ui.fly)}>✈</button></div>
      <RoomLights />
      <span class="grow"></span>
      <Segmented size="xs" label="Camera" value={ui.camera} onchange={v => (ui.camera = v)} options={[['front', 'Front'], ['foh', 'FOH'], ['side', 'Side'], ['top', 'Top'], ['stage', 'Band']]} />
      <Segmented size="xs" label="Render quality" value={ui.quality} onchange={v => (ui.quality = v)} options={[['high', 'High'], ['medium', 'Med'], ['low', 'Low']]} />
    </div>
    <div class="looks">
      <span class="lbl">Preview</span>
      {#each main.cues as c, i (c.id)}{const cols = $derived(G().looks[i]?.colors || ['#333'])}
        <button type="button" class={['look', { on: i === cur }]} style="--a:{cols[0]};--b:{cols.at(-1)}" onclick={() => send('light_go', { list: main.id, cue: c.id })}>{c.name}</button>{/each}
      <span class="grow"></span>
      <Button size="xs" variant={G().blackout ? 'danger' : 'ghost'} onclick={() => send('light_set', { key: 'blackout', value: !G().blackout })}>{G().blackout ? 'Blackout on' : 'Blackout'}</Button>
    </div>
  </div>

  <aside class="right">
    {#if selObj}
      <Panel title={NAMES[selObj.type]}>
        {#snippet actions()}<Button size="xs" variant="ghost" title="Focus (F)" onclick={() => view?.focus()}>Focus</Button><Button size="xs" onclick={() => (ui.design = null)}>Done</Button>{/snippet}
        <input class="field pf-name" value={selObj.name} aria-label="Name" onchange={e => patchObj(selObj.id, { name: e.currentTarget.value })} />
        <h5>Position</h5>
        <div class="g3"><Num label="X" value={selObj.x} onchange={v => patchObj(selObj.id, { x: v })} /><Num label="Y" value={selObj.y} min={0} onchange={v => patchObj(selObj.id, { y: v })} /><Num label="Z" value={selObj.z} onchange={v => patchObj(selObj.id, { z: v })} /></div>
        <h5>Size</h5>
        <div class="g3"><Num label="W" value={selObj.w} min={0.05} onchange={v => patchObj(selObj.id, { w: v })} /><Num label="H" value={selObj.h} min={0.05} onchange={v => patchObj(selObj.id, { h: v })} /><Num label="D" value={selObj.d} min={0.02} onchange={v => patchObj(selObj.id, { d: v })} /></div>
        <div class="g2"><Num label="Turn" value={selObj.ry} step={5} min={-360} max={360} unit="°" onchange={v => patchObj(selObj.id, { ry: v })} />
          <div class="pf-quick">{#each [-90, 0, 90, 180] as a (a)}<button type="button" onclick={() => patchObj(selObj.id, { ry: a })}>{a}°</button>{/each}</div></div>
        {#if selObj.type === 'led' || selObj.type === 'screen'}
          <h5>Shows</h5>
          <Segmented size="xs" value={selObj.content || 'look'} options={[['look', 'Look'], ['slides', 'Lyric'], ['media', 'Media'], ['colour', 'Colour'], ['off', 'Off']]} onchange={v => patchObj(selObj.id, { content: v })} />
          {#if selObj.content === 'media'}
            <Select label="Media" value={selObj.media || ''} options={[['', (live.L.media || []).length ? 'Choose a video or image…' : 'Add media on the Media page'], ...((live.L.media || []) as any[]).map(m => [m.id, m.name] as [string, string])]} onchange={v => patchObj(selObj.id, { media: v || null })} />
          {:else if selObj.content === 'colour'}
            <div class="pf-sw">{#each SWATCH.slice(3) as c (c)}<button type="button" style="--c:{c}" aria-label="Colour {c}" onclick={() => patchObj(selObj.id, { color: c })}></button>{/each}<ColorDot value={selObj.color || '#ffffff'} onchange={c => patchObj(selObj.id, { color: c })} /></div>
          {/if}
          <p class="hint">Look: the rig's colours pixel-mapped across the wall. Lyric: the slide on air. Media: a video or image from the Media page.</p>
          {#if selObj.type === 'led'}<Prop label="Shape"><Segmented size="xs" value="" options={[['16:9', '16:9'], ['4:3', '4:3'], ['tall', 'Portrait']]} onchange={v => patchObj(selObj.id, { h: Math.round(selObj.w * (v === '16:9' ? 9 / 16 : v === '4:3' ? 0.75 : 1.75) * 100) / 100 })} /></Prop>{/if}
        {:else if !['person', 'mic'].includes(selObj.type)}
          <h5>Colour</h5>
          <div class="pf-sw">{#each SWATCH as c (c)}<button type="button" class={{ on: selObj.color === c }} style="--c:{c}" aria-label="Colour {c}" onclick={() => patchObj(selObj.id, { color: c })}></button>{/each}<ColorDot value={selObj.color || '#808080'} onchange={c => patchObj(selObj.id, { color: c })} /></div>
        {/if}
        {#if selObj.type === 'truss' || selObj.type === 'ring'}
          <h5>Hang fixtures here</h5>
          <Select label="Fixture type" value={hangType} options={[...G().builtin, ...(G().profiles as any[])].map(p => [p.id, p.name] as [string, string])} onchange={v => (hangType = v)} />
          <div class="pf-row"><input class="field" type="number" min="1" max="40" bind:value={hangCount} aria-label="How many" /><Button size="sm" variant="primary" onclick={() => hangOn(selObj)}>Hang {hangCount}</Button>
            <span class="grow"></span><Button size="sm" title="Space the fixtures on this truss evenly" onclick={() => spread(selObj)}>Spread evenly</Button></div>
          <p class="hint">{onTruss(selObj).length} fixtures on it. They join a group named after the truss: one lane on the timeline.</p>
        {/if}
        <div class="pf-row"><Button size="sm" onclick={duplicate}>Duplicate ⌘D</Button><Button size="sm" title="A copy on the other side of the stage" onclick={mirror}>Mirror ⇆</Button><span class="grow"></span><Button size="sm" variant="ghost" onclick={remove}>Delete</Button></div>
      </Panel>
    {:else if selFix}
      {const p = $derived(fpos(selFix))}{const r = $derived(((selFix as any).rot ?? [0, 0]) as number[])}
      <Panel title="Fixture">
        {#snippet actions()}<Button size="xs" variant="ghost" onclick={() => view?.focus()}>Focus</Button><Button size="xs" onclick={() => (ui.design = null)}>Done</Button>{/snippet}
        <input class="field pf-name" value={selFix.name} aria-label="Name" onchange={e => send('light_fixture', { id: selFix.id, fields: { name: e.currentTarget.value } })} />
        <div class="pf-dmx"><b>{profiles()[selFix.profile]?.name.split(' (')[0]}</b><span>Universe {selFix.universe} · {selFix.address}–{selFix.address + footprint(selFix) - 1}</span></div>
        <h5>Position</h5>
        <div class="g3"><Num label="X" value={p[0]} onchange={v => placeFixture(selFix.id, [v, p[1], p[2]], null)} /><Num label="Y" value={p[1]} min={0} onchange={v => placeFixture(selFix.id, [p[0], v, p[2]], null)} /><Num label="Z" value={p[2]} onchange={v => placeFixture(selFix.id, [p[0], p[1], v], null)} /></div>
        <h5>Hung</h5>
        <div class="g2"><Num label="Tilt" value={r[0]} step={5} min={-180} max={180} unit="°" onchange={v => placeFixture(selFix.id, p, [v, r[1]])} /><Num label="Turn" value={r[1]} step={5} min={-360} max={360} unit="°" onchange={v => placeFixture(selFix.id, p, [r[0], v])} /></div>
        <div class="pf-quick">{#each [['Down', 0], ['Front 30°', -30], ['Back 30°', 30], ['Floor', 180]] as [l, t] (l)}<button type="button" onclick={() => placeFixture(selFix.id, p, [Number(t), r[1]])}>{l}</button>{/each}</div>
        <div class="pf-row"><Button size="sm" active={testing === selFix.id} onclick={() => test(selFix.id)}>Test</Button><Button size="sm" title="Add the same fixture on the other side" onclick={mirror}>Mirror ⇆</Button><span class="grow"></span>
          <Button size="sm" variant="ghost" onclick={() => { send('light_fixtures_delete', { ids: [selFix.id] }); ui.design = null; }}>Remove</Button></div>
      </Panel>
    {:else}
      <Panel title="Stage">
        <h5>Deck</h5>
        <div class="g3"><Num label="W" value={stage.width} min={4} max={60} step={0.5} onchange={v => saveStage({ ...stage, width: v })} /><Num label="D" value={stage.depth} min={3} max={40} step={0.5} onchange={v => saveStage({ ...stage, depth: v })} /><Num label="H" value={stage.deck} min={0} max={3} step={0.1} onchange={v => saveStage({ ...stage, deck: v })} /></div>
        <Prop label="Shape"><Segmented size="xs" value={stage.shape || 'end'} options={SHAPES} onchange={v => saveStage({ ...stage, shape: v as Stage['shape'] })} /></Prop>
        <Prop label="Floor"><Select value={stage.floor} options={FLOORS} onchange={v => saveStage({ ...stage, floor: v })} /></Prop>
        <Prop label="Back wall"><Select value={stage.wall} options={WALLS} onchange={v => saveStage({ ...stage, wall: v })} /></Prop>
        <Fader label="Haze" value={stage.haze} color="var(--info)" onchange={(v, done) => done && saveStage({ ...stage, haze: v })} />
      </Panel>
      <Panel title="How to">
        <ul class="help">
          <li>Drag parts and fixtures from the <b>Library</b> onto the stage, or click to add them in the middle.</li>
          <li>Click anything to select it. <b>W</b> move · <b>E</b> rotate · <b>R</b> scale · <b>F</b> focus.</li>
          <li>Drag empty space to look around, scroll to zoom.</li>
          <li><b>Room lights</b> (☀) light the whole space up, or take it dark to see only the show. Preview looks along the bottom.</li>
          <li><b>✈ Fly</b> (V): a free camera. Drag to look, <b>W A S D</b> to move, E / Q up and down, Shift faster.</li>
        </ul>
      </Panel>
    {/if}
  </aside>
</div>

<style>
  .designer { display: grid; grid-template-columns: clamp(200px, 20vw, 256px) minmax(0, 1fr) clamp(220px, 22vw, 288px); height: 100%; min-height: 0; }
  .pf-left, .right { min-height: 0; background: var(--surface); display: flex; flex-direction: column; }
  .pf-left { border-right: 1px solid var(--line); }
  .right { border-left: 1px solid var(--line); overflow: auto; }
  .pf-scroll { flex: 1; min-height: 0; overflow: auto; padding: 4px 0 12px; }
  section { padding: 8px 12px; }
  h4 { margin: 4px 0 8px; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--text-3); }
  h5 { margin: 4px 0 -4px; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--text-3); }
  .presets { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
  .preset { display: grid; gap: 2px; padding: 8px; border: 0; border-radius: var(--r-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); text-align: left; color: var(--text); cursor: pointer; }
  .preset span { color: var(--text-3); font-size: 10.5px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .preset:hover { box-shadow: inset 0 0 0 1px var(--line-3); }
  .preset.on { box-shadow: inset 0 0 0 1.5px var(--accent); background: var(--accent-bg); }
  .pf-cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .pf-card { display: grid; justify-items: center; gap: 2px; padding: 8px 4px 6px; border: 0; border-radius: var(--r-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); cursor: grab; }
  .pf-card:hover { background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--line-3); }
  .pf-card:active { cursor: grabbing; }
  .pf-card i { font-style: normal; font-size: 20px; line-height: 24px; color: var(--text-2); }
  .pf-card span { font-size: 11px; text-align: center; line-height: 1.2; }
  .pf-card small { font: 9.5px var(--mono); color: var(--text-3); }
  .rows { display: grid; gap: 2px; }
  .frow { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: none; color: var(--text-2); cursor: grab; text-align: left; font-size: 12px; }
  .frow:hover { background: var(--surface-2); color: var(--text); }
  .frow i { font-style: normal; color: var(--yellow); width: 14px; text-align: center; }
  .frow span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .frow small, .tree small { font: 10px var(--mono); color: var(--text-3); margin-left: auto; }
  .tree { list-style: none; margin: 0; padding: 0 6px; }
  .tree .head { padding: 10px 8px 4px; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--text-3); }
  .tree button { display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: none; color: var(--text-2); cursor: pointer; text-align: left; font-size: 12px; }
  .tree button:hover { background: var(--surface-2); color: var(--text); }
  .tree button.on { background: var(--accent-bg); color: var(--text); box-shadow: inset 0 0 0 1px rgba(10,132,255,.4); }
  .tree i { font-style: normal; width: 14px; text-align: center; color: var(--text-3); }
  .tree .fx { color: var(--yellow); }
  .view { position: relative; min-width: 0; overflow: hidden; }
  .pf-bar { position: absolute; top: 10px; left: 10px; right: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; pointer-events: none; z-index: 4; }
  .pf-bar > :not(.grow) { pointer-events: auto; }
  .pf-bar > .grow { pointer-events: none; min-width: 0; }
  .tools { display: flex; padding: 3px; gap: 2px; border-radius: 10px; background: rgba(20,20,24,.78); backdrop-filter: blur(14px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08), 0 8px 24px rgba(0,0,0,.4); }
  .tools button { width: 30px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--text-2); font-size: 15px; cursor: pointer; }
  .tools button:hover:not(:disabled) { background: rgba(255,255,255,.08); color: var(--text); }
  .tools button.on { background: var(--accent); color: #fff; }
  .tools button:disabled { opacity: .3; cursor: default; }
  .looks { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; gap: 4px; align-items: center; padding: 5px; border-radius: 12px; overflow-x: auto;
    background: rgba(20,20,24,.78); backdrop-filter: blur(14px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08), 0 8px 24px rgba(0,0,0,.4); }
  .lbl { padding: 0 6px; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--text-3); }
  .look { flex: none; height: 28px; padding: 0 10px; border: 0; border-radius: 7px; color: #fff; font-size: 11.5px; font-weight: 600; cursor: pointer; text-shadow: 0 1px 2px rgba(0,0,0,.6);
    background: linear-gradient(135deg, color-mix(in srgb, var(--a) 65%, #000), color-mix(in srgb, var(--b) 45%, #000)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
  .look:hover { filter: brightness(1.2); }
  .look.on { box-shadow: inset 0 0 0 2px #fff; }
  .field { height: 30px; padding: 0 9px; border: 0; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); }
  .pf-name { width: 100%; font-weight: 600; }
  .g3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; align-items: center; }
  .pf-quick { display: flex; gap: 3px; flex-wrap: wrap; }
  .pf-quick button { height: 24px; padding: 0 7px; border: 0; border-radius: 5px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); font-size: 11px; cursor: pointer; }
  .pf-quick button:hover { color: var(--text); }
  .pf-sw { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .pf-sw button { width: 22px; height: 22px; border: 0; border-radius: 50%; background: var(--c); cursor: pointer; box-shadow: inset 0 0 0 1px rgba(255,255,255,.2); }
  .pf-sw button.on { box-shadow: 0 0 0 2px var(--accent); }
  .pf-dmx { display: grid; gap: 2px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); }
  .pf-dmx span { font: 11px var(--mono); color: var(--text-3); }
  .pf-row { display: flex; gap: 6px; align-items: center; }
  .hint { color: var(--text-3); font-size: 11.5px; margin: 0; }
  .help { margin: 0; padding-left: 16px; display: grid; gap: 6px; color: var(--text-2); font-size: 12px; }
</style>
