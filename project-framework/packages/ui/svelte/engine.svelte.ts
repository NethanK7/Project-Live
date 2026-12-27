// The engine, as Svelte state: the state, library, live and lights messages, plus a typed send().
//   const live = engine<State, Commands>();
//   live.S.lighting.bpm            reactive: components update when the engine changes it
//   live.send('light_tap', {})     checked against the app's contract (contract/types.d.ts)
// Messages are replaced whole (never mutated), so they are kept as raw state: no proxies, no cost
// for the 10-a-second lights message.
import { app } from '/framework/core.js';

export function engine<S, C>() {
  let S = $state.raw<S>(app.S);
  let L = $state.raw<any>(app.L);
  let lights = $state.raw<any>(app.lights || {});
  let LV = $state.raw<any>(app.LV);
  let connected = $state(true);
  app.subscribe('state', () => (S = app.S));
  app.subscribe('library', () => (L = app.L));
  app.subscribe('lights', () => (lights = { ...app.lights, at: performance.now() }));
  app.subscribe('live', () => (LV = app.LV));
  app.subscribe('conn', (ok: boolean) => (connected = ok));
  return {
    get S() { return S; },
    get L() { return L; },
    get lights() { return lights; },
    get LV() { return LV; },
    get connected() { return connected; },
    send<K extends keyof C & string>(type: K, ...fields: {} extends C[K] ? [C[K]?] : [C[K]]) {
      app.send({ type, ...(fields[0] as object) });
    },
  };
}
