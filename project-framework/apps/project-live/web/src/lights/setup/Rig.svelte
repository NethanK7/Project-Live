<!-- Step 1, the rig: add fixtures (the next free DMX address is worked out for you, and a fixture never
     straddles two universes), check the patch sheet, group them, send them out, test each one. -->
<script lang="ts">
  import { Button, Pill, Segmented, Select } from '@project-framework/ui';
  import { footprint, G, kindOf, profiles, send } from '../store.svelte';
  import Stage3D from '../show/Stage3D.svelte';
  let { next }: { next: () => void } = $props();

  let profile = $state('drgb'), count = $state(4), universe = $state(1), address = $state<number | null>(null), name = $state('');
  const types = $derived([...G().builtin, ...(G().profiles as any[])].filter(p => p.kind !== 'fx' || true).map(p => [p.id, p.name] as [string, string]));
  const width = $derived(profiles()[profile]?.channels.length || 1);
  // the first address after everything already patched in this universe
  const nextFree = $derived.by(() => {
    const used = G().fixtures.filter(f => f.universe === universe).map(f => f.address + footprint(f));
    return Math.max(1, ...used);
  });
  const start = $derived(address ?? nextFree);
  const fits = $derived(start + width * count - 1 <= 512);
  const clash = $derived(new Set(G().clashes as number[]));
  const unis = $derived([...new Set([...G().fixtures.map(f => f.universe), ...Object.keys(G().outputs).map(Number)])].sort((a, b) => a - b));
  const KIND: Record<string, string> = { par: 'Pars', mover: 'Movers', strobe: 'Strobes', dimmer: 'Dimmers', fx: 'Effects' };

  function add() {
    send('light_patch', { profile, count, universe, address: address ?? null, name: name.trim() || null });
    address = null; name = '';
  }
  function groupByType() {
    const by: Record<string, number[]> = {};
    for (const f of G().fixtures) (by[kindOf(f)] ||= []).push(f.id);
    for (const [k, ids] of Object.entries(by)) {
      const existing = G().groups.find(g => g.name === KIND[k]);
      send('light_group', { name: KIND[k] || k, fixtures: ids, id: existing?.id ?? null });
    }
    if (G().fixtures.length > 1) {
      const sorted = [...G().fixtures].sort((a, b) => a.x - b.x), half = Math.ceil(sorted.length / 2);
      for (const [n, ids] of [['Left', sorted.slice(0, half)], ['Right', sorted.slice(half)]] as const)
        send('light_group', { name: n, fixtures: ids.map(f => f.id), id: G().groups.find(g => g.name === n)?.id ?? null });
    }
  }
  let testing = $state<number | null>(null);
  function test(id: number) {           // full white for a moment, then hand it back
    testing = id;
    send('light_prog', { fixtures: [id], values: { dim: 1, hex: '#ffffff', pan: 0.5, tilt: 0.7 } });
    setTimeout(() => { send('light_clear', {}); testing = null; }, 900);
  }
  const out = (u: number, patch: object) => send('light_output', { universe: u, output: { ...((G().outputs as any)[String(u)] || { protocol: 'off', host: '', address: u - 1, sacn: u, priority: 100, device: '' }), ...patch } });
  const nodes = $derived(G().nodes as any[]);
  const found = $derived(((G() as any).found || []) as any[]);
  const status = (u: number) => (G().status as Record<string, string>)[String(u)];
</script>

<div class="pf-rig">
  <div class="pf-step">
    <div><h2>Set up your rig</h2><p class="lead">Add your fixtures by type. Project Live gives each one the next free DMX address, so set the same address on the fixture itself (its manual says how).</p></div>
    <div class="pf-card add">
      <label>Type<Select label="Fixture type" value={profile} options={types} onchange={v => (profile = v)} /></label>
      <label>How many<input class="field" type="number" min="1" max="64" bind:value={count} /></label>
      <label>Universe<input class="field" type="number" min="1" max="32768" bind:value={universe} /></label>
      <label>Start address<input class="field" type="number" min="1" max="512" placeholder="{nextFree} (next free)" value={address ?? ''} oninput={e => (address = e.currentTarget.value ? Number(e.currentTarget.value) : null)} /></label>
      <label>Name<input class="field" placeholder={profiles()[profile]?.name.split(' (')[0]} bind:value={name} /></label>
      <Button variant="primary" icon="plus" disabled={!count} onclick={add}>Add {count}</Button>
      <p class="calc">{count} × {width} ch → <span class="mono">U{universe} · {start}–{start + width * count - 1}</span>{#if !fits}<span class="warn"> · runs past 512: the rest goes on to universe {universe + 1}</span>{/if}</p>
    </div>

    <div class="pf-card">
      <div class="pf-h"><h3>Patch sheet</h3>{#if clash.size}<Pill tone="warn">{clash.size} address clash{clash.size === 1 ? '' : 'es'}</Pill>{/if}<span class="grow"></span>
        <Button size="sm" disabled={!G().fixtures.length} onclick={groupByType}>Make groups</Button></div>
      {#if G().fixtures.length}
        <table><thead><tr><th>#</th><th>Name</th><th>Type</th><th>Universe</th><th>Address</th><th></th></tr></thead><tbody>
          {#each G().fixtures as f (f.id)}
            <tr class={{ clash: clash.has(f.id) }}>
              <td class="mono">{f.id}</td>
              <td><input class="cell" value={f.name} onchange={e => send('light_fixture', { id: f.id, fields: { name: e.currentTarget.value } })} /></td>
              <td class="muted">{profiles()[f.profile]?.name.split(' (')[0]}</td>
              <td><input class="cell mono n" type="number" min="1" value={f.universe} onchange={e => send('light_fixture', { id: f.id, fields: { universe: Number(e.currentTarget.value) } })} /></td>
              <td class="mono"><span class="addr"><input class="cell mono n" type="number" min="1" max="512" value={f.address} onchange={e => send('light_fixture', { id: f.id, fields: { address: Number(e.currentTarget.value) } })} /><span class="end">– {f.address + footprint(f) - 1}</span></span></td>
              <td class="pf-acts"><Button size="xs" active={testing === f.id} onclick={() => test(f.id)}>Test</Button>
                <Button size="xs" variant="ghost" label="Remove {f.name}" onclick={() => send('light_fixtures_delete', { ids: [f.id] })}>✕</Button></td>
            </tr>
          {/each}
        </tbody></table>
        <p class="muted small">Groups: {G().groups.map(g => g.name).join(', ') || 'none yet. Make groups splits them by type and into left and right.'}</p>
      {:else}<p class="muted">No fixtures yet. Add some above: the 3D stage shows them as you go.</p>{/if}
    </div>

    <div class="pf-card">
      <div class="pf-h"><h3>Outputs</h3><span class="grow"></span>
        <Button size="sm" icon="search" disabled={G().scanning} onclick={() => send('light_discover', {})}>{G().scanning ? 'Scanning…' : 'Scan for hardware'}</Button></div>
      {#each unis.length ? unis : [1] as u (u)}
        {const o = $derived((G().outputs as any)[String(u)] || { protocol: 'off' })}
        <div class="pf-route">
          <b>Universe {u}</b>
          <Segmented size="xs" label="Protocol for universe {u}" value={o.protocol} options={[['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN'], ['usb', 'USB DMX']]} onchange={p => out(u, { protocol: p })} />
          {#if o.protocol === 'artnet'}<input class="field" placeholder="Node IP (blank: broadcast)" value={o.host} onchange={e => out(u, { host: e.currentTarget.value })} />
          {:else if o.protocol === 'sacn'}<input class="field" type="number" min="1" placeholder="sACN universe" value={o.sacn} onchange={e => out(u, { sacn: Number(e.currentTarget.value) })} />
          {:else if o.protocol === 'usb'}<Select label="USB interface" value={o.device || ''} options={[['', (G().ports as string[]).length ? 'Choose…' : 'None found'], ...(G().ports as string[]).map(p => [p, p.replace('/dev/', '')] as [string, string])]} onchange={d => out(u, { device: d })} />{/if}
          <span class="grow"></span>
          {#if o.protocol === 'off'}<Pill>Off</Pill>{:else if status(u)}<Pill tone="warn">{status(u)}</Pill>{:else if status(u) === ''}<Pill tone="ok">● Sending</Pill>{:else}<Pill>Starting</Pill>{/if}
        </div>
      {/each}
      {#if G().error}<p class="warn small">{G().error}</p>{/if}
      {#if nodes.length}
        <div class="found"><h4>Art-Net nodes</h4>
          {#each nodes as n (n.ip)}
            <div class="node"><b>{n.name || 'Node'}</b><span class="mono">{n.ip}</span>
              <span class="muted small">{n.ports?.length ? `outputs universe ${n.ports.map((p: number) => p + 1).join(', ')}` : 'no output ports reported'}</span><span class="grow"></span>
              <Button size="xs" onclick={() => out(n.ports?.length ? n.ports[0] + 1 : unis[0] || 1, { protocol: 'artnet', host: n.ip, ...(n.ports?.length ? { address: n.ports[0] } : {}) })}>Use</Button></div>
          {/each}
          <Button size="sm" variant="primary" onclick={() => send('light_connect', {})}>Connect every universe to its node</Button>
        </div>
      {/if}
      {#if found.length}
        <div class="found"><div class="pf-h"><h4>Lights answering on the network (RDM)</h4><span class="grow"></span>
          {#if found.some(d => d.state === 'new' && d.profile)}<Button size="xs" variant="primary" onclick={() => send('light_adopt', { uids: found.filter(d => d.state === 'new').map(d => d.uid) })}>Patch all new</Button>{/if}</div>
          <table><thead><tr><th>Light</th><th>Universe</th><th>Address</th><th>Ch</th><th>In your patch</th><th></th></tr></thead><tbody>
            {#each found as d (d.uid)}
              <tr><td><b>{d.label || d.model || 'Unknown'}</b><div class="muted small">{d.manufacturer} {d.model && d.label ? `· ${d.model}` : ''}</div></td>
                <td class="mono">{d.universe}</td><td class="mono">{d.address ?? '—'}</td><td class="mono">{d.footprint ?? '—'}</td>
                <td>{#if d.state === 'ok'}<Pill tone="ok">✓ {G().fixtures.find(f => f.id === d.fixture)?.name}</Pill>
                  {:else if d.state === 'size'}<Pill tone="warn">Patched with a different channel count</Pill>
                  {:else if d.state === 'moved'}<Pill tone="warn">Its address changed</Pill>
                  {:else}<span class="muted">Not patched</span>{/if}</td>
                <td class="pf-acts">{#if d.state !== 'ok'}{#if d.profile}<Button size="xs" onclick={() => send('light_adopt', { uids: [d.uid] })}>Patch as {profiles()[d.profile]?.name.split(' (')[0]}</Button>{:else}<span class="muted small">Make a {d.footprint}-channel type in Console › Patch</span>{/if}{/if}</td></tr>
            {/each}
          </tbody></table>
        </div>
      {/if}
      {#if (G().ports as string[]).length}<p class="muted small">USB interfaces: {(G().ports as string[]).map(p => p.replace('/dev/', '')).join(', ')}</p>{/if}
      <p class="muted small">Scan finds Art-Net nodes on this network and the lights behind them that speak RDM (their type, address and channel count), so you can patch them in one click. No hardware yet? Leave it Off: everything still plays on the stage views.</p>
    </div>
    <div class="pf-next"><Button variant="primary" size="md" disabled={!G().fixtures.length} onclick={next}>Next: songs →</Button></div>
  </div>
  <div class="preview"><Stage3D camera="wide" /></div>
</div>

<style>
  .pf-rig { display: grid; grid-template-columns: minmax(520px, 1.1fr) minmax(0, 1fr); height: 100%; min-height: 0; }
  .preview { position: relative; border-left: 1px solid var(--line); }
  .add { grid-template-columns: 2.2fr .8fr .8fr 1fr 1.3fr auto; align-items: end; }
  .add label { display: grid; gap: 4px; font-size: 11px; color: var(--text-3); min-width: 0; }
  .calc { grid-column: 1 / -1; margin: 0; color: var(--text-2); font-size: 12px; }
  .warn { color: var(--warn); }
  .pf-h { display: flex; align-items: center; gap: 8px; }
  .muted { color: var(--text-2); } .small { font-size: 11.5px; }
  .cell { height: 26px; width: 100%; padding: 0 6px; border: 0; border-radius: 4px; background: transparent; color: var(--text); }
  .cell:hover, .cell:focus { background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); }
  .n { width: 52px; text-align: right; }
  .addr { display: inline-flex; align-items: center; gap: 2px; }
  .end { color: var(--text-3); }
  .pf-acts { display: flex; gap: 4px; justify-content: flex-end; align-items: center; }
  tr.clash td { background: rgba(255, 159, 10, .08); }
  .pf-route { display: flex; align-items: center; gap: 10px; }
  .pf-route b { width: 86px; font-weight: 600; }
  .pf-route .field { width: 200px; }
  .found { display: grid; gap: 8px; padding-top: 6px; border-top: 1px solid var(--line); }
  .found h4 { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--text-3); }
  .node { display: flex; align-items: center; gap: 10px; }
</style>
