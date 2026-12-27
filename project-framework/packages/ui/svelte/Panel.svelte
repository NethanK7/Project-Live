<!-- A Resolve-style panel: a small caps header, an optional action on the right, then the body. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let { title, actions, children, flush = false }: { title: string; actions?: Snippet; children: Snippet; flush?: boolean } = $props();
</script>
<section class="fp">
  <header><h3>{title}</h3><span class="grow"></span>{@render actions?.()}</header>
  <div class={['pf-body', { flush }]}>{@render children()}</div>
</section>
<style>
  .fp { border-bottom: 1px solid var(--line); }
  header { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; }
  h3 { font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--text-3); }
  .pf-body { padding: 0 12px 12px; display: grid; gap: 10px; }
  .pf-body.flush { padding: 0; gap: 0; }
</style>
