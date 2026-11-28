<script lang="ts">
	import { watchGroup } from './groups';

	let { gid }: { gid: string } = $props();
	let name = $state('…');
	$effect(() =>
		watchGroup(
			gid,
			(g) => (name = g?.name ?? 'Onbekende groep'),
			() => (name = 'Groep')
		)
	);
</script>

{name}
