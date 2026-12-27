<!-- The right-click menu in the Stage designer: what you can do with what is under the pointer. -->
<script lang="ts">
  let { x, y, items, onclose }: { x: number; y: number; items: ([string, () => void, string?] | null)[]; onclose: () => void } = $props();
  let menu = $state<HTMLDivElement>();
  let pos = $state<{ x: number; y: number }>({ x: 0, y: 0 });
  $effect(() => {
    pos = { x, y };
    if (!menu) return;
    menu.querySelector('button')?.focus();
    const p = menu.offsetParent as HTMLElement | null;
    if (!p) return;
    const maxX = Math.max(8, p.clientWidth - menu.offsetWidth - 8);
    const maxY = Math.max(8, p.clientHeight - menu.offsetHeight - 8);
    pos = { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
  });
  function key(e: KeyboardEvent) {
    const all = [...menu!.querySelectorAll('button')], i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') onclose();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus(); }
  }
</script>
<svelte:window onpointerdown={e => { if (!menu?.contains(e.target as Node)) onclose(); }} />
<div class="menu" role="menu" tabindex="-1" bind:this={menu} style="left:{pos.x}px;top:{pos.y}px" onkeydown={key}>
  {#each items as it, i (i)}
    {#if it}<button type="button" role="menuitem" onclick={() => { it[1](); onclose(); }}><span>{it[0]}</span>{#if it[2]}<kbd>{it[2]}</kbd>{/if}</button>
    {:else}<hr />{/if}
  {/each}
</div>
<style>
  .menu { position: absolute; z-index: 20; min-width: 200px; padding: 4px; border-radius: 10px; background: rgba(24,24,28,.94); backdrop-filter: blur(16px);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,.1), 0 16px 40px rgba(0,0,0,.55); outline: none; }
  button { display: flex; align-items: center; gap: 12px; width: 100%; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; background: none; color: var(--text); font-size: 12.5px; text-align: left; cursor: pointer; }
  button:hover, button:focus { background: var(--accent); color: #fff; outline: none; }
  span { flex: 1; }
  kbd { font: 10.5px var(--mono); color: var(--text-3); }
  button:hover kbd, button:focus kbd { color: rgba(255,255,255,.8); }
  hr { border: 0; height: 1px; margin: 4px 6px; background: rgba(255,255,255,.08); }
</style>
