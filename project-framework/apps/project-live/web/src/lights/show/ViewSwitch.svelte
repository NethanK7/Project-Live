<script lang="ts">
  import { Segmented } from '@project-framework/ui';
  import { ui } from '../store.svelte';
</script>
<span title="Tab switches"><Segmented size="xs" label="View" value={ui.view} onchange={v => (ui.view = v)} options={[['arrangement', 'Arrangement'], ['session', 'Session']]} /></span>
