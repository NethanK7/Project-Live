// Project Live's own UI helpers, shared by its modules (the framework's are in /framework/kit.js).
import { esc, ic } from '/framework/kit.js';

// Section colours, shared by slides, the song bar and the lighting map.
const GROUPS = [['pre-chorus', '#ff9f0a'], ['chorus', '#ff375f'], ['bridge', '#bf5af2'], ['verse', '#0a84ff'],
  ['intro', '#64d2ff'], ['outro', '#64d2ff'], ['ending', '#64d2ff'], ['tag', '#ffd60a']];
export const groupColor = name => (GROUPS.find(([k]) => String(name).toLowerCase().includes(k)) || [0, '#8e8e93'])[1];

// A media thumbnail; clicking it plays the item on Program, dragging it adds it to the playlist.
export function thumb(m, on = false) {
  const src = `/media/${encodeURIComponent(m.id)}`;
  return `<div class="thumb ${on ? 'on' : ''}" draggable="true" data-drag-media="${esc(m.id)}" data-act="media.play" data-v="${esc(m.id)}" title="${esc(m.name)}" tabindex="0" role="button" data-key="m-${esc(m.id)}">
    ${m.kind === 'video' ? `<video src="${src}#t=1" muted preload="metadata" playsinline></video>` : `<img src="${src}" alt="" loading="lazy">`}
    <span class="kind">${ic(m.kind === 'video' ? 'video' : 'photo', 'sm')}</span></div>`;
}
