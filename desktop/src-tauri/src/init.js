// Injected into every window before the page's own scripts run.
// Gives the UI the same `window.pl` the Electron preload provides.
(function () {
  if (window.pl) return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);

  window.pl = {
    pickAudio: () => invoke('pick_audio'),
    openOutput: kind => { invoke('open_output', { kind }); },
  };

  // -webkit-app-region does nothing in WKWebView, so drag the operator window
  // by its top bar ourselves (but not by the controls inside it).
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || !e.target.closest) return;
    if (!e.target.closest('header.top')) return;
    if (e.target.closest('button, .seg, input, select, textarea, a')) return;
    e.preventDefault();
    invoke('window_drag', { double: e.detail === 2 });
  }, true);
})();
