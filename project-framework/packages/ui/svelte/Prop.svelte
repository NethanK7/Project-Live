<!-- A labelled row in an inspector: label on the left, the control on the right, an optional hint below. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let { label, hint = '', children }: { label: string; hint?: string; children: Snippet } = $props();
</script>
<div class="pf-row"><span class="l">{label}</span><div class="c">{@render children()}</div></div>
{#if hint}<p class="pf-h">{hint}</p>{/if}
<style>
  .pf-row { display: grid; grid-template-columns: 92px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 28px; }
  .l { color: var(--text-2); font-size: 12px; }
  .c { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .pf-h { color: var(--text-3); font-size: 11.5px; margin: -6px 0 0 102px; }
</style>
