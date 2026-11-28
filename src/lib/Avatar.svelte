<script lang="ts">
	let {
		name,
		photoUrl,
		size = 36
	}: { name: string; photoUrl: string | null; size?: number } = $props();
	let broken = $state(false);
	const initial = $derived((name.trim()[0] ?? '?').toUpperCase());
</script>

{#if photoUrl && !broken}
	<img
		class="avatar"
		src={photoUrl}
		alt=""
		width={size}
		height={size}
		style:width="{size}px"
		style:height="{size}px"
		referrerpolicy="no-referrer"
		onerror={() => (broken = true)}
	/>
{:else}
	<span
		class="avatar"
		style:width="{size}px"
		style:height="{size}px"
		style:font-size="{size / 2.2}px"
		aria-hidden="true"
	>
		{initial}
	</span>
{/if}
