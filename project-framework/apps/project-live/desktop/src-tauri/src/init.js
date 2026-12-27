// Injected into every window before the page's own scripts run.
// Gives the UI `window.pl`, the bridge to the desktop shell.
(function () {
  if (window.pl) return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);

  window.pl = {
    shell: 'tauri',
    pickAudio: () => invoke('pick_audio'),
    pickMedia: () => invoke('pick_media'),
    pickFiles: ({ title, extensions, multiple } = {}) =>
      invoke('pick_files', { title, extensions, multiple }),
    displays: () => invoke('displays'),
    openOutput: (kind, displayIndex) =>
      invoke('open_output', { kind, displayIndex: displayIndex ?? null }),
    closeOutput: kind => invoke('close_output', { kind }),
    outputs: () => invoke('outputs'),
  };

  // Lets the UI make room for the traffic lights (html.tauri).
  const markHtml = () => {
    if (!document.documentElement) return false;
    document.documentElement.classList.add('tauri');
    return true;
  };
  if (!markHtml()) {
    const watcher = new MutationObserver(() => { if (markHtml()) watcher.disconnect(); });
    watcher.observe(document, { childList: true });
  }

  // -webkit-app-region does nothing in WKWebView, so drag the window
  // by its top bar ourselves (but not by the controls inside it).
  const BAR = 'header.topbar, header.top, header.toolbar';    // the shell's top bar (packages/ui/shell.js)
  const CONTROLS = 'button, input, select, textarea, a, [role=button], .seg, .no-drag';
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || !e.target.closest) return;
    if (!e.target.closest(BAR)) return;
    if (e.target.closest(CONTROLS)) return;
    e.preventDefault();
    invoke('window_drag', { double: e.detail === 2 });
  }, true);
})();
