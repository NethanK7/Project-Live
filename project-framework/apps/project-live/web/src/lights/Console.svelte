<!-- Lights › Console: the full lighting desk (patch in detail, outputs and the DMX monitor, cue lists,
     the sequencer, song follow). Still the plain-JS screens from ui/modules/lights/, re-drawn into this
     box on every change until they move to Svelte too. -->
<script lang="ts">
  import { patch } from '/framework/kit.js';
  import { live } from './store.svelte';
  let { legacy }: { legacy: { render: () => string; live: () => void } } = $props();
  let box: HTMLDivElement;
  $effect(() => { live.S; patch(box, legacy.render()); legacy.live(); });
  $effect(() => { live.lights; legacy.live(); });
</script>
<div class="console" bind:this={box}></div>
<style>.console { height: 100%; min-height: 0; overflow: hidden; }</style>
