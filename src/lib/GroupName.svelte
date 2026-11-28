<script lang="ts">
	import { t } from './i18n/index.svelte';
	import { watchGroup } from './groups';

	let { gid }: { gid: string } = $props();
	let name = $state('…');
	$effect(() =>
		watchGroup(
			gid,
			(g) => (name = g?.name ?? t('group.unknown')),
			() => (name = t('group.title'))
		)
	);
</script>

{name}
