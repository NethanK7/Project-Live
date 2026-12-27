<!-- An icon from the window's sprite (<symbol id="i-name"> in the page). -->
<script lang="ts">
  let { name, size = 'sm' }: { name: string; size?: 'sm' | 'md' | 'lg' } = $props();
</script>
<svg class="ic {size === 'md' ? '' : size}" aria-hidden="true"><use href="#i-{name}" /></svg>
