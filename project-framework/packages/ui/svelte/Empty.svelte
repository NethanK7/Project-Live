<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  let { icon = '', title, text = '', children }: { icon?: string; title: string; text?: string; children?: Snippet } = $props();
</script>
<div class="pf-empty">
  {#if icon}<span class="i"><Icon name={icon} size="lg" /></span>{/if}
  <h2>{title}</h2>{#if text}<p>{text}</p>{/if}
  {#if children}<div class="pf-acts">{@render children()}</div>{/if}
</div>
<style>
  .pf-empty { display: grid; justify-items: center; align-content: center; gap: 8px; padding: 32px 20px; text-align: center; height: 100%; }
  .i { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text-2); margin-bottom: 4px; }
  h2 { font-size: 15px; font-weight: 600; }
  p { color: var(--text-2); max-width: 420px; }
  .pf-acts { display: flex; gap: 8px; margin-top: 8px; }
</style>
