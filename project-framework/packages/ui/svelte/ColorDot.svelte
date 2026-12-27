<script lang="ts">
  let { value, onchange, label = 'Colour', size = 24 }: { value: string; onchange: (hex: string) => void; label?: string; size?: number } = $props();
</script>
<label class="pf-dot" style="--c:{value};--s:{size}px" title={label}><input type="color" {value} aria-label={label} onchange={e => onchange((e.currentTarget as HTMLInputElement).value)} /></label>
<style>
  .pf-dot { position: relative; display: inline-block; width: var(--s); height: var(--s); border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 1px rgba(255,255,255,.25), 0 0 10px color-mix(in srgb, var(--c) 45%, transparent); cursor: pointer; flex: none; }
  input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
</style>
