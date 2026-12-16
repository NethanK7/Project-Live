// Project Live operator window: entry point.
// Everything shown here comes from the engine over one WebSocket:
//   library  songs, playlists, media           (when they change)
//   state    slides, layers, theme, timers...  (on every change)
//   live     audio level and AI status         (about 5 times a second)
//   lights   fixture colours                   (10 times a second)
//
// The code is split by feature into plain scripts that share one global scope, loaded in this
// order by operator.html (all deferred, so they run in order before this module):
//   core.js       helpers, state, message handling
//   pad.js        ambient drone pad (Web Audio)
//   views.js      toolbar, sidebar, slide grid, monitors
//   inspector.js  right-hand inspector tabs
//   pages.js      bottom page bar: Media, Lights, AI, Screens pages
//   lights.js     look editor and DMX patch dialogs
//   panels.js     dock, toasts, song editor, screens, settings
//   events.js     commands, clicks, keyboard shortcuts
//   palette.js    command palette (Cmd+K)
import { connect } from '/ui/ws.js';

send = connect(onMessage, ok => {
  $('#conn').classList.toggle('ok', ok);
  $('#conn').title = ok ? 'Connected to the engine' : 'Reconnecting to the engine…';
});
