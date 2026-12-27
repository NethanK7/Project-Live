<script lang="ts">
  import type { Snippet } from 'svelte';
  let { tone = '', children }: { tone?: '' | 'ok' | 'warn' | 'live' | 'accent'; children: Snippet } = $props();
</script>
<span class="pf-pill {tone}">{@render children()}</span>
<style>
  .pf-pill { display: inline-flex; align-items: center; gap: 5px; height: 20px; padding: 0 8px; border-radius: 20px; font-size: 11px; font-weight: 500;
    background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); white-space: nowrap; }
  .ok { color: var(--pvw); background: rgba(48, 209, 88, .1); box-shadow: inset 0 0 0 1px rgba(48, 209, 88, .3); }
  .warn { color: var(--warn); background: rgba(255, 159, 10, .1); box-shadow: inset 0 0 0 1px rgba(255, 159, 10, .3); }
  .live { color: #fff; background: var(--pgm); box-shadow: none; }
  .accent { color: var(--accent); background: var(--accent-bg); box-shadow: inset 0 0 0 1px rgba(10, 132, 255, .35); }
</style>
