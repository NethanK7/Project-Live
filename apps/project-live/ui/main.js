// Project Live operator window: the list of modules. To add a feature, write ui/modules/<name>/index.js
// (the contract is at the top of project-framework/ui/core.js), import it here, and give the engine a matching
// module in conductor/modules/ if it needs one.
import { app, start } from '/framework/core.js';
import shell from '/framework/shell.js';
import lyrics from './modules/lyrics/index.js';
import lights from './modules/lights/index.js';
import sound from './modules/sound/index.js';
import pad from './modules/pad/index.js';
import ai from './modules/ai/index.js';
import media from './modules/media/index.js';
import screens from './modules/screens/index.js';
import remote from './modules/remote/index.js';

app.brand = {
  name: 'Project Live', logo: '/ui/logo-mark.png', wordmark: '/ui/logo.png',
  about: 'Presentation software that follows the band: it hears the song, follows the words and the music, and runs the slides and the lights.',
  footer: () => `Library: <code>${app.S.library_path || ''}</code>`,
};

for (const m of [shell, lyrics, lights, sound, pad, ai, media, screens, remote]) {
  app.register(m);
  if (m.css) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${m.css}">`);
}
start();
window.app = app;      // for the console while developing
