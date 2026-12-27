<script lang="ts">
  let { value, options, onchange, label = '' }: { value: string; options: [string, string][]; onchange: (v: string) => void; label?: string } = $props();
</script>
<select class="field" {value} aria-label={label || undefined} onchange={e => onchange((e.currentTarget as HTMLSelectElement).value)}>
  {#each options as [v, l] (v)}<option value={v}>{l}</option>{/each}
</select>
<style>
  select { width: 100%; min-width: 0; height: 28px; padding: 0 8px; border: 0; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text); }
  select:hover { box-shadow: inset 0 0 0 1px var(--line-3); }
</style>
