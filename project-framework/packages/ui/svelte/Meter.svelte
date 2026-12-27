<!-- A level meter, 0..1. `hit` lights the cap (a transient). -->
<script lang="ts">
  let { value = 0, color = 'var(--pvw)', vertical = false, hit = false }: { value?: number; color?: string; vertical?: boolean; hit?: boolean } = $props();
</script>
<span class={['m', { vertical, hit }]} style="--v:{Math.min(1, Math.max(0, value))};--c:{color}" aria-hidden="true"><i></i></span>
<style>
  .m { position: relative; display: block; height: 4px; width: 100%; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
  i { position: absolute; inset: 0; transform-origin: left; transform: scaleX(var(--v)); background: var(--c); transition: transform 90ms linear; }
  .vertical { height: 100%; width: 4px; }
  .vertical i { transform-origin: bottom; transform: scaleY(var(--v)); }
  .hit { box-shadow: 0 0 8px var(--c); }
</style>
