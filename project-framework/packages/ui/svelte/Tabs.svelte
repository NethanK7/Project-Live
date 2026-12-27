<script lang="ts" generics="T extends string">
  import type { Snippet } from 'svelte';
  let { value, tabs, onchange, end }: { value: T; tabs: [T, string][]; onchange: (v: T) => void; end?: Snippet } = $props();
</script>
<div class="pf-tabs" role="tablist">
  {#each tabs as [v, l] (v)}
    <button class={{ sel: v === value }} type="button" role="tab" aria-selected={v === value} onclick={() => onchange(v)}>{l}</button>
  {/each}
  <span class="grow"></span>{@render end?.()}
</div>
<style>
  .pf-tabs { display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 12px; border-bottom: 1px solid var(--line); }
  button { position: relative; height: 40px; padding: 0 12px; border: 0; background: none; color: var(--text-2); font-weight: 500; cursor: pointer; }
  button:hover { color: var(--text); }
  .sel { color: var(--text); }
  .sel::after { content: ''; position: absolute; left: 12px; right: 12px; bottom: -1px; height: 2px; border-radius: 2px; background: var(--text); }
</style>
