// Project Live › Lights, built with Svelte: mounted into the Lights page by ui/modules/lights/index.js.
import { mount as svelteMount, unmount } from 'svelte';
import Lights from './Lights.svelte';
import { ui } from './store.svelte';

export function mount(target: HTMLElement, legacy: { render: () => string; live: () => void }) {
  const c = svelteMount(Lights, { target, props: { legacy } });
  return () => unmount(c);
}
export const toggleView = () => { if (ui.tab === 'show') ui.view = ui.view === 'session' ? 'arrangement' : 'session'; };
export const tab = () => ui.tab;
export const setTab = (t: 'show' | 'stage' | 'setup' | 'console') => { ui.tab = t; };
