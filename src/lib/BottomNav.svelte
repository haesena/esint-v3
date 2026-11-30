<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons';
	import { t, type MessageKey } from './i18n/index.svelte';
	import { activeGroup } from './activeGroup.svelte';

	type Tab = 'start' | 'groups' | 'lists' | 'gifts' | 'poems' | 'archive';

	const gid = $derived(activeGroup.groupId);
	const path = $derived(page.url.pathname);
	const current = $derived<Tab | null>(
		path === '/'
			? 'start'
			: path.startsWith('/archive')
				? 'archive'
				: path === '/groups' || path === '/groups/new' || path.startsWith('/invite')
					? 'groups'
					: /^\/groups\/[^/]+\/gifts/.test(path)
						? 'gifts'
						: /^\/groups\/[^/]+\/poems/.test(path)
							? 'poems'
							: /^\/groups\/[^/]+/.test(path) && !/\/manage$/.test(path)
								? 'lists'
								: null
	);

	const tabs = $derived<{ id: Tab; icon: IconName; label: MessageKey; href: string | null }[]>([
		{ id: 'start', icon: 'home', label: 'nav.start', href: resolve('/') },
		{ id: 'groups', icon: 'users', label: 'nav.groups', href: resolve('/groups') },
		{
			id: 'lists',
			icon: 'list-check',
			label: 'nav.lists',
			href: gid ? resolve('/groups/[gid]', { gid }) : null
		},
		{
			id: 'gifts',
			icon: 'gift',
			label: 'nav.gifts',
			href: gid ? resolve('/groups/[gid]/gifts', { gid }) : null
		},
		{
			id: 'poems',
			icon: 'feather',
			label: 'nav.poems',
			href: gid ? resolve('/groups/[gid]/poems', { gid }) : null
		},
		{ id: 'archive', icon: 'archive', label: 'nav.archive', href: resolve('/archive') }
	]);
</script>

<nav class="bottom-nav" aria-label={t('nav.main')}>
	{#each tabs as tab (tab.id)}
		{#if tab.href}
			<!-- tab.href comes from resolve() above. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={tab.href}
				class:current={current === tab.id}
				aria-current={current === tab.id ? 'page' : undefined}
			>
				<Icon name={tab.icon} size={22} />
				<span>{t(tab.label)}</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{:else}
			<span class="disabled" aria-disabled="true">
				<Icon name={tab.icon} size={22} />
				<span>{t(tab.label)}</span>
			</span>
		{/if}
	{/each}
</nav>

<style>
	.bottom-nav {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 50;
		display: flex;
		justify-content: space-around;
		background: var(--surface);
		border-top: 1px solid var(--border);
		padding: 0.35rem 0.25rem calc(0.35rem + env(safe-area-inset-bottom));
	}
	a,
	.disabled {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.1rem;
		font-size: 0.7rem;
		font-weight: 600;
		color: var(--muted);
		text-decoration: none;
		padding: 0.25rem 0;
		border-radius: 10px;
		min-width: 0;
	}
	a.current {
		color: var(--red);
	}
	.disabled {
		opacity: 0.4;
	}
	/* Very narrow phones (320–359 px): six labels only fit a bit smaller. */
	@media (max-width: 359px) {
		.bottom-nav {
			padding-left: 0;
			padding-right: 0;
		}
		a,
		.disabled {
			font-size: 0.62rem;
			letter-spacing: -0.01em;
		}
	}
	span {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}
</style>
