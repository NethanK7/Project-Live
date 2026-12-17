// Lyrics › what the operator has chosen on this computer (not engine state).
import { prefs } from '/framework/kit.js';

export const ui = {
  song: prefs.get('lyrics.song', null),        // the song open in the slide grid
  query: '',                                   // library search
  tab: prefs.get('lyrics.tab', 'theme'),       // inspector tab
  click: prefs.get('lyrics.click', 'live'),    // where a click on a slide goes: live or preview
  zoom: prefs.get('lyrics.zoom', 190),         // slide card width
  lastLive: null,
  pendingTitle: null,                          // a new song opens once the engine has saved it
};

export function set(key, value) {
  ui[key] = value;
  prefs.set('lyrics.' + key, value);
}
