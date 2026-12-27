<script lang="ts" generics="T extends string | number">
  let { value, options, onchange, size = 'sm', label = '' }: { value: T; options: [T, string][]; onchange: (v: T) => void; size?: 'xs' | 'sm'; label?: string } = $props();
</script>
<div class="pf-seg {size}" role="radiogroup" aria-label={label || undefined}>
  {#each options as [v, l] (v)}
    <button class={{ sel: v === value }} type="button" role="radio" aria-checked={v === value} onclick={() => onchange(v)}>{l}</button>
  {/each}
</div>
<style>
  .pf-seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); }
  button { border: 0; background: transparent; color: var(--text-2); height: 24px; padding: 0 10px; border-radius: 4px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .xs button { height: 20px; padding: 0 7px; font-size: 11.5px; }
  button:hover { color: var(--text); }
  .sel { background: var(--surface-3); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,.5), inset 0 0 0 1px var(--line-3); }
</style>
