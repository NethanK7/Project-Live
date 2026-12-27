<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  let { variant = 'default', size = 'sm', icon = '', active = false, disabled = false, title = '', label = '', onclick, children }: {
    variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'accent' | 'go';
    size?: 'xs' | 'sm' | 'md' | 'lg';
    icon?: string; active?: boolean; disabled?: boolean; title?: string; label?: string;
    onclick?: (e: MouseEvent) => void; children?: Snippet;
  } = $props();
</script>
<button type="button" class={[`fb ${variant} ${size}`, { active }]} {disabled} {title} aria-label={label || undefined} aria-pressed={active || undefined} {onclick}>
  {#if icon}<Icon name={icon} />{/if}{@render children?.()}
</button>
<style>
  .fb { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 11px; border: 0;
    border-radius: var(--r-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--line-2); color: var(--text);
    font-weight: 500; white-space: nowrap; cursor: pointer; transition: background .12s, box-shadow .12s, transform .08s, color .12s; }
  .fb:hover { background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--line-3); }
  .fb:active { transform: scale(.97); }
  .fb:disabled { opacity: .4; pointer-events: none; }
  .xs { height: 22px; padding: 0 8px; font-size: 11.5px; gap: 4px; }
  .md { height: 32px; padding: 0 14px; }
  .lg { height: 40px; padding: 0 18px; font-size: 14px; }
  .primary, .active { background: var(--text); color: #000; box-shadow: none; }
  .primary:hover, .active:hover { background: #fff; box-shadow: none; }
  .accent { background: var(--accent); color: #fff; box-shadow: none; }
  .accent:hover { background: #2b95ff; box-shadow: none; }
  .danger { background: var(--pgm); color: #fff; box-shadow: none; }
  .danger:hover { background: #ff5b52; box-shadow: none; }
  .go { background: var(--pvw); color: #001a08; box-shadow: none; font-weight: 700; letter-spacing: .04em; }
  .go:hover { background: #46e06c; box-shadow: none; }
  .ghost { background: transparent; box-shadow: none; color: var(--text-2); }
  .ghost:hover { background: var(--surface-2); color: var(--text); box-shadow: none; }
</style>
