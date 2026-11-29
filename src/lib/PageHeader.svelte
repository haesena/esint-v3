<script lang="ts">
	import type { Snippet } from 'svelte';
	import GroupName from './GroupName.svelte';
	import Icon from './Icon.svelte';
	import { t } from './i18n/index.svelte.js';

	/**
	 * Same header on every page: the group name (or another small line above), the page title,
	 * icon buttons on the right and an optional short explanation. Deeper pages pass `back`
	 * (a resolved href) for an arrow on the left.
	 */
	let {
		gid,
		eyebrow,
		title,
		subtitle,
		back,
		backLabel,
		actions
	}: {
		gid?: string;
		eyebrow?: string;
		title: string;
		subtitle?: string;
		back?: string;
		backLabel?: string;
		actions?: Snippet;
	} = $props();
</script>

<header class="page-header">
	{#if back}
		<!-- `back` is already a resolved route. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			class="icon-link back"
			href={back}
			aria-label={backLabel ?? t('common.back')}
			title={backLabel ?? t('common.back')}
		>
			<Icon name="arrow-left" />
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/if}
	<div class="text">
		{#if gid}
			<span class="group"><GroupName {gid} /></span>
		{:else if eyebrow}
			<span class="group">{eyebrow}</span>
		{/if}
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
		flex: 1;
	}
	.back {
		margin: 0 0 0.1rem -0.5rem;
		flex-shrink: 0;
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
