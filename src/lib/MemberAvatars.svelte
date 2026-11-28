<script lang="ts">
	import Avatar from './Avatar.svelte';
	import type { Member } from './model';

	let { members }: { members: Member[] } = $props();
</script>

<span class="avatars">
	{#each members as m (m.id)}
		<Avatar name={m.displayName} photoUrl={m.photoUrl} size={28} />
	{/each}
</span>

<style>
	.avatars {
		display: inline-flex;
	}
	.avatars :global(.avatar + .avatar) {
		margin-left: -8px;
		border: 2px solid var(--surface);
	}
</style>
