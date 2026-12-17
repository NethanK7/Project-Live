// Lights › Outputs: where each universe goes (Art-Net, sACN, USB DMX), finding nodes, a DMX monitor.
import { app } from '/framework/core.js';
import { $$, esc, ic, panel, seg, select } from '/framework/kit.js';
import { G, send, ui } from './common.js';

const PROTO = [['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN'], ['usb', 'USB DMX']];

function route(g, u) {
  const o = g.outputs[String(u)] || { protocol: 'off', host: '', address: u - 1, sacn: u, priority: 100, device: '' };
  const status = g.status[String(u)];
  const pill = o.protocol === 'off' ? '<span class="pill">Off</span>' : status ? `<span class="pill warn" title="${esc(status)}">Error</span>` : status === '' ? '<span class="pill ok">Sending</span>' : '<span class="pill">Starting</span>';
  const field = (k, v, ph, extra = '') => `<input class="field" value="${esc(v)}" placeholder="${esc(ph)}" data-change="lights.outField" data-u="${u}" data-k="${k}" ${extra}>`;
  const detail = {
    off: '<span class="muted small">Not sent anywhere</span>',
    artnet: `<label>Node IP${field('host', o.host, '255.255.255.255 (broadcast)')}</label>
      <label>Art-Net universe${field('address', o.address, '', 'type="number" min="0" max="32767" class="field num"')}<small>${o.address >> 8}.${(o.address >> 4) & 15}.${o.address & 15} (net.sub.uni)</small></label>`,
    sacn: `<label>sACN universe${field('sacn', o.sacn, '', 'type="number" min="1" max="63999"')}</label>
      <label>Priority${field('priority', o.priority, '100', 'type="number" min="0" max="200"')}</label>
      <label>Unicast to${field('host', o.host, 'multicast (default)')}</label>`,
    usb: `<label>Interface${select('lights.outDevice', [['', g.ports.length ? 'Choose…' : 'None found'], ...g.ports.map(p => [p, p.replace('/dev/', '')])], o.device, `data-u="${u}"`)}</label>`,
  }[o.protocol];
  return `<article class="route ${o.protocol}" data-key="u${u}">
    <header><b>Universe ${u}</b>${pill}<span class="grow"></span>${seg('lights.outProto', PROTO, o.protocol, `data-u="${u}"`, 'sm')}
      ${g.fixtures.some(f => f.universe === u) ? '' : `<button type="button" class="btn xs ghost icon" data-act="lights.outDelete" data-v="${u}" aria-label="Remove">${ic('x', 'sm')}</button>`}</header>
    <div class="route-body">${detail}</div>
    ${status ? `<p class="error">${esc(status)}</p>` : ''}
  </article>`;
}

function monitor(g, unis) {
  return panel('DMX monitor', `<div class="row-acts pad"><span class="label-sm">Universe</span>
      <div class="seg sm">${unis.map(u => `<button type="button" data-act="lights.monitor" data-v="${u}" class="${u === ui.universe ? 'sel' : ''}">${u}</button>`).join('')}</div>
      <span class="muted small">What is being sent, channel by channel</span></div>
    <div class="dmx" data-keep="dmx-${ui.universe}">${Array.from({ length: 512 }, (_, i) => `<i><b>${i + 1}</b><span>0</span></i>`).join('')}</div>`);
}

export function render() {
  const g = G();
  const unis = [...new Set([...g.fixtures.map(f => f.universe), ...Object.keys(g.outputs).map(Number)])].sort((a, b) => a - b);
  if (!unis.includes(ui.universe)) ui.universe = unis[0] || 1;
  return `<div class="split two">
    <div class="main-scroll"><div class="page-head"><h1>Outputs</h1><span class="sub">Where each universe of DMX goes</span><span class="grow"></span>
      <button type="button" class="btn sm" data-act="lights.outAdd">${ic('plus', 'sm')}Universe</button></div>
      <div class="routes">${unis.map(u => route(g, u)).join('') || '<p class="hint">Patch fixtures first.</p>'}</div>
      ${monitor(g, unis.length ? unis : [1])}</div>
    <aside class="side right"><div class="scroll">
      ${panel('Find Art-Net nodes', `<div class="stack"><button type="button" class="btn" data-act="lights.discover">${ic('search', 'sm')}Search the network</button>
        ${g.error ? `<p class="error">${esc(g.error)}</p>` : ''}
        ${g.nodes.map(n => `<div class="node"><div><b>${esc(n.name || 'Art-Net node')}</b><small>${esc(n.ip)} · ${esc(n.long)}</small></div>
          <button type="button" class="btn xs" data-act="lights.useNode" data-v="${esc(n.ip)}" title="Send universe ${ui.universe} to this node">Use for U${ui.universe}</button></div>`).join('')}</div>`)}
      ${panel('USB interfaces', `<div class="stack">${g.ports.length ? g.ports.map(p => `<code>${esc(p)}</code>`).join('') : '<p class="hint">None plugged in. An Enttec DMX USB Pro (or a compatible "Pro" widget) shows up here.</p>'}
        <button type="button" class="btn sm" data-act="lights.discover">Rescan</button></div>`)}
      ${panel('Connecting the rig', `<ol class="tips">
        <li><b>Network (best):</b> plug an Art-Net or sACN node into the same network as this Mac (a switch, or straight into the Mac with a USB-C Ethernet adapter). Give it a fixed IP, e.g. 2.0.0.10 or 192.168.1.50, and set this Mac on the same range.</li>
        <li>Press <b>Search the network</b> and <b>Use</b> the node, or type its IP. Set the node port to the same Art-Net universe as here.</li>
        <li><b>USB:</b> plug in an Enttec DMX USB Pro, choose USB DMX and the interface.</li>
        <li>From the node's DMX out, run a 3- or 5-pin DMX cable to the first fixture, then fixture to fixture (daisy chain), and put a terminator (120 Ω) in the last one.</li>
        <li>On every fixture set the DMX mode and start address shown on the Patch tab.</li>
        <li>No hardware? Run QLC+ with an Art-Net input on this Mac and send to 127.0.0.1.</li></ol>`)}
    </div></aside></div>`;
}

export function live() {
  const box = document.querySelector('.page[data-page="lights"] .dmx'), d = app.lights?.dmx;
  if (!box || !d) return;
  $$('i', box).forEach((cell, i) => {
    const v = d[i] ?? 0, s = cell.lastChild;
    if (s.textContent !== String(v)) { s.textContent = v; cell.style.setProperty('--v', v / 255); }
  });
}

const out = (u, patch) => send('light_output', { universe: Number(u), output: { ...(G().outputs[String(u)] || {}), ...patch } });
export const actions = {
  outProto: el => out(el.dataset.u, { protocol: el.dataset.v }),
  outField: el => out(el.dataset.u, { [el.dataset.k]: el.type === 'number' ? Number(el.value) : el.value.trim() }),
  outDevice: el => out(el.dataset.u, { device: el.value }),
  outDelete: el => send('light_output_delete', { universe: Number(el.dataset.v) }),
  outAdd: () => { const used = new Set([...G().fixtures.map(f => f.universe), ...Object.keys(G().outputs).map(Number)]); let u = 1; while (used.has(u)) u++; out(u, { protocol: 'off' }); ui.universe = u; },
  discover: () => send('light_discover'),
  useNode: el => out(ui.universe, { protocol: 'artnet', host: el.dataset.v }),
  monitor: el => { ui.universe = Number(el.dataset.v); send('light_monitor', { universe: ui.universe }); app.render(); },
};
