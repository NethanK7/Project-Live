<!-- A small number field with its unit: commits on Enter or leaving the field. -->
<script lang="ts">
  let { label, value, onchange, step = 0.1, min = -999, max = 999, unit = 'm' }:
    { label: string; value: number; onchange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string } = $props();
  const commit = (e: Event) => { const v = Number((e.currentTarget as HTMLInputElement).value); if (Number.isFinite(v)) onchange(Math.min(max, Math.max(min, v))); };
</script>
<label class="num"><span>{label}</span><input type="number" {step} {min} {max} value={Math.round(value * 1000) / 1000} onchange={commit} aria-label={label} /><i>{unit}</i></label>
<style>
  .num { display: flex; align-items: center; height: 28px; border-radius: var(--r-sm); background: var(--bg-sunk); box-shadow: inset 0 0 0 1px var(--line-2); min-width: 0; }
  .num:focus-within { box-shadow: inset 0 0 0 1px var(--accent); }
  span { padding: 0 6px 0 8px; font: 600 10.5px var(--mono); color: var(--text-3); }
  input { flex: 1; min-width: 0; width: 100%; height: 100%; border: 0; background: none; color: var(--text); font: 12px var(--mono); text-align: right; outline: none; appearance: textfield; -moz-appearance: textfield; }
  input::-webkit-inner-spin-button { display: none; }
  i { font-style: normal; padding: 0 8px 0 3px; color: var(--text-3); font-size: 11px; }
</style>
