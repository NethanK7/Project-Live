// Remote control: the iPad / phone remote and OSC. No page: a pane in Settings.
import { app } from '/framework/core.js';
import { esc, prop, toggle } from '/framework/kit.js';

function render() {
  const S = app.S, r = S.remote;
  return `<h2>Remote control</h2>
    <div class="group">${prop('iPad and phone remote', toggle('remote.enabled', r.enabled, 'iPad and phone remote'), 'Run the show from a tablet or phone on the same Wi-Fi')}
      ${r.enabled ? `<div class="prop"><div class="lab"><span>Open in Safari on the iPad${(S.remote_urls || []).map(u => `<code class="url">${esc(u)}</code>`).join('')}</span></div></div>
        ${prop('PIN', `<span class="pin">${esc(r.pin)}</span><button type="button" class="btn sm" data-act="remote.renew" title="Every connected device has to enter the new PIN">New PIN</button>`)}` : ''}</div>
    <p>Then tap Share › Add to Home Screen so it opens full screen like an app. The remote runs slides, Take, modes, Listen, messages, timers, looks and blackout. It cannot change songs, media, files or settings.</p>
    <h4>OSC</h4>
    <div class="group">${prop('OSC over the network', toggle('remote.osc', S.osc.enabled, 'OSC'), 'Companion, Stream Deck, TouchOSC, QLab')}
      ${prop('UDP port', `<input class="field" style="width:90px" type="number" min="1024" max="65535" value="${S.osc.port}" data-change="remote.port" aria-label="UDP port">`)}</div>
    <p>Addresses: <code>/pl/next</code> <code>/pl/prev</code> <code>/pl/take</code> <code>/pl/black</code> <code>/pl/clear/all</code> <code>/pl/mode/auto</code> <code>/pl/slide 3</code> <code>/pl/look/Warm</code> <code>/pl/listen/start</code> <code>/pl/timer/&lt;id&gt;/start</code></p>
    <h4>HTTP on this Mac</h4>
    <p>For a Stream Deck “Website” action: <code>${esc(location.origin)}/api/next</code>, <code>/api/prev</code>, <code>/api/take</code>, <code>/api/clear/all</code>, <code>/api/look/Warm</code>, <code>/api/status</code>.</p>`;
}

export default {
  id: 'remote', title: 'Remote control', icon: 'remote',
  about: 'The iPad / phone remote, OSC and the HTTP API.',
  css: '/ui/modules/remote/remote.css',
  settings: { title: 'Remote control', icon: 'remote', render },
  actions: {
    enabled: el => app.send({ type: 'remote', enabled: el.checked }),
    renew: () => app.send({ type: 'remote', renew_pin: true }),
    osc: el => app.send({ type: 'osc', enabled: el.checked }),
    port: el => app.send({ type: 'osc', port: Number(el.value) }),
  },
};
