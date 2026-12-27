<!-- Room lights: from a dark room (only the show's lights) to everything lit up, to see the set. -->
<script lang="ts">
  import { ui } from '../store.svelte';
  const LEVELS: [string, number][] = [['Dark', 0], ['Dim', 0.2], ['Work', 0.55], ['Full', 1]];
</script>
<div class="room" role="group" aria-label="Room lights">
  <svg class="ic" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" /></svg>
  {#each LEVELS as [l, v] (l)}<button type="button" class={{ on: Math.abs(ui.room - v) < 0.04 }} onclick={() => (ui.room = v)}>{l}</button>{/each}
  <input type="range" min="0" max="1" step="0.01" bind:value={ui.room} aria-label="Room light level" />
</div>
<style>
  .room { display: flex; align-items: center; gap: 1px; height: 32px; padding: 0 6px 0 8px; border-radius: 10px; background: rgba(20,20,24,.8); backdrop-filter: blur(14px);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,.08), 0 8px 24px rgba(0,0,0,.35); max-width: 100%; }
  .ic { color: var(--yellow); margin-right: 4px; flex: none; display: block; }
  button { height: 24px; padding: 0 7px; border: 0; border-radius: 6px; background: none; color: var(--text-2); font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  button:hover { color: var(--text); background: rgba(255,255,255,.06); }
  button.on { background: rgba(255,214,10,.16); color: var(--yellow); }
  input { width: 58px; margin-left: 4px; accent-color: var(--yellow); }
  @media (max-width: 1200px) { input { width: 44px; } button { padding: 0 5px; font-size: 11px; } }
</style>
