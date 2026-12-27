<script lang="ts">
  let { checked, onchange, label }: { checked: boolean; onchange: (on: boolean) => void; label: string } = $props();
</script>
<button type="button" class={['pf-sw', { on: checked }]} role="switch" aria-checked={checked} aria-label={label} onclick={() => onchange(!checked)}><i></i></button>
<style>
  .pf-sw { position: relative; width: 34px; height: 20px; border: 0; padding: 0; border-radius: 20px; background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--line-3); cursor: pointer; transition: background .15s; flex: none; }
  .pf-sw i { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.4); transition: transform .18s var(--ease); }
  .on { background: var(--pvw); box-shadow: none; }
  .on i { transform: translateX(14px); }
</style>
