<script lang="ts">
	import type { Snippet } from 'svelte';
	import GroupName from './GroupName.svelte';

	/**
	 * Same header on the group's pages (lists, gifts, poems): the group name, the page title,
	 * icon buttons on the right and an optional short explanation.
	 */
	let {
		gid,
		title,
		subtitle,
		actions
	}: { gid: string; title: string; subtitle?: string; actions?: Snippet } = $props();
</script>

<header class="page-header">
	<div class="text">
		<span class="group"><GroupName {gid} /></span>
		<h1>{title}</h1>
	</div>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</header>
{#if subtitle}<p class="subtitle">{subtitle}</p>{/if}

<style>
	.page-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 0.25rem 0 0.5rem;
	}
	.text {
		min-width: 0;
	}
	.group {
		display: block;
		font-size: 0.85rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	h1 {
		margin: 0;
		color: var(--red);
		line-height: 1.15;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		flex-shrink: 0;
	}
	.actions :global(.icon-link) {
		margin: 0;
	}
	.subtitle {
		margin: 0 0 1rem;
		color: var(--muted);
		font-size: 0.95rem;
	}
</style>
