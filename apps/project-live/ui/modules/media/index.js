// Media: images and videos for the media layer and as backgrounds behind the lyrics.
import { app, pickFiles } from '/framework/core.js';
import { esc, ic, prefs, seg } from '/framework/kit.js';
import { thumb } from '../../shared.js';

let filter = prefs.get('media.filter', 'all');
const send = c => app.send(c);

function render() {
  const { S, L } = app;
  const ml = S.media_layer && app.mediaItem(S.media_layer.id);
  const bg = S.theme.bg.startsWith('media:') && app.mediaItem(S.theme.bg.slice(6));
  const videos = L.media.filter(m => m.kind === 'video').length;
  const list = L.media.filter(m => filter === 'all' || (filter === 'video') === (m.kind === 'video'));
  return `<div class="main-scroll"><div class="media-page">
    <section class="media-hero">
      <div class="screen pgm" data-keep="pgm"><iframe src="/audience?monitor=1" title="Program" tabindex="-1"></iframe><span class="tag pgm">PROGRAM</span></div>
      <div class="info">
        <span class="label">${ml ? '<i class="live-dot"></i>On the media layer' : 'Media layer'}</span>
        <h2>${ml ? esc(ml.name) : 'Nothing playing'}</h2>
        <p class="muted">${ml ? (ml.kind === 'video' ? 'Video, playing on Program over the background.' : 'Image, on Program.') : 'Click any item below to put it on Program.'}</p>
        <dl class="stats"><div><dt>Images</dt><dd>${L.media.length - videos}</dd></div><div><dt>Videos</dt><dd>${videos}</dd></div>
          <div><dt>Background</dt><dd class="ell">${bg ? esc(bg.name) : esc(S.theme.bg)}</dd></div></dl>
        <div class="row-acts">${ml ? `<button type="button" class="btn" data-act="media.stop">${ic('stop', 'sm')}Stop media</button>` : ''}
          <button type="button" class="btn primary" data-act="media.add">${ic('plus', 'sm')}Add media</button></div>
      </div>
    </section>
    <div class="page-head" style="margin-top:28px"><h1>Library</h1><span class="sub">${list.length} item${list.length === 1 ? '' : 's'}</span><span class="grow"></span>
      ${seg('media.filter', [['all', 'All'], ['image', 'Images'], ['video', 'Videos']], filter)}</div>
    ${list.length ? `<div class="media-grid">${list.map(m => {
      const on = S.media_layer?.id === m.id, isBg = S.theme.bg === 'media:' + m.id;
      return `<article class="media-card ${on ? 'on' : ''}" data-key="${esc(m.id)}">${thumb(m, on)}
        <span class="play">${ic('play', 'sm')}${on ? 'On Program' : 'Play'}</span>
        ${on ? '<span class="tag pgm air">ON AIR</span>' : isBg ? '<span class="tag air">BACKGROUND</span>' : ''}
        <footer><span class="t" title="${esc(m.name)}">${esc(m.name)}</span>
          <button type="button" class="btn xs ${isBg ? 'on' : ''}" data-act="media.background" data-v="${esc(m.id)}" title="Use behind the lyrics">Background</button>
          <button type="button" class="btn xs ghost icon" data-act="media.remove" data-v="${esc(m.id)}" title="Remove from Project Live (the file stays on disk)" aria-label="Remove">${ic('trash', 'sm')}</button></footer></article>`;
    }).join('')}</div>`
    : `<div class="empty">${ic('photo')}<h2>${L.media.length ? 'Nothing here' : 'No media yet'}</h2><p>${L.media.length ? 'Try another filter.' : 'Images and videos are played from where they are on disk.'}</p></div>`}
  </div></div>`;
}

const add = async () => { const paths = await pickFiles('media'); if (paths.length) send({ type: 'media_add', paths }); };

export default {
  id: 'media', title: 'Media', icon: 'photo', order: 5, page: true,
  css: '/ui/modules/media/media.css',
  about: 'Images and videos on the media layer and behind the lyrics.',
  render,
  actions: {
    play: el => send({ type: 'media_play', id: el.dataset.v }),
    stop: () => send({ type: 'clear', layer: 'media' }),
    add,
    remove: el => send({ type: 'media_remove', id: el.dataset.v }),
    background: el => send({ type: 'theme', key: 'bg', value: app.S.theme.bg === 'media:' + el.dataset.v ? 'aurora' : 'media:' + el.dataset.v }),
    filter: el => { filter = el.dataset.v; prefs.set('media.filter', filter); app.render(); },
  },
  keys: { 'm': ['Stop the media', () => send({ type: 'clear', layer: 'media' })] },
  palette: () => [{ label: 'Add media…', run: add }, { label: 'Stop the media', hint: 'M', run: () => send({ type: 'clear', layer: 'media' }) }],
};
