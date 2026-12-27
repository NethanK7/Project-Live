<!-- A step bar for a guided setup: each step is done, current or still to do; any step can be opened. -->
<script lang="ts">
  let { steps, current, onchange }: { steps: { id: string; title: string; done: boolean }[]; current: string; onchange: (id: string) => void } = $props();
</script>
<ol class="pf-steps">
  {#each steps as s, i (s.id)}
    <li><button class={{ 'pf-cur': s.id === current, done: s.done }} type="button" aria-current={s.id === current ? 'step' : undefined} onclick={() => onchange(s.id)}>
      <span class="n">{#if s.done}✓{:else}{i + 1}{/if}</span><span>{s.title}</span></button></li>
  {/each}
</ol>
<style>
  .pf-steps { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
  li { flex: 1; }
  button { display: flex; align-items: center; gap: 10px; width: 100%; height: 44px; padding: 0 12px; border: 0; border-radius: var(--r);
    background: var(--surface); box-shadow: inset 0 0 0 1px var(--line); color: var(--text-2); font-weight: 500; cursor: pointer; text-align: left; }
  button:hover { background: var(--surface-2); color: var(--text); }
  .n { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; font-size: 11.5px; font-weight: 600;
    background: var(--surface-3); color: var(--text-2); flex: none; }
  .done .n { background: rgba(48, 209, 88, .15); color: var(--pvw); }
  .pf-cur { background: var(--surface-2); color: var(--text); box-shadow: inset 0 0 0 1px var(--line-3); }
  .pf-cur .n { background: var(--text); color: #000; }
</style>
