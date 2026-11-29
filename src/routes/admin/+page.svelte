<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import { loadOverview, type AdminAccount, type AdminGroup } from '#lib/admin.js';
	import { session } from '#lib/session.svelte.js';

	let accounts = $state<AdminAccount[]>([]);
	let groups = $state<AdminGroup[]>([]);
	let loaded = $state(false);
	let error = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		loadOverview()
			.then((o) => {
				({ accounts, groups } = o);
				loaded = true;
			})
			.catch((e: unknown) => {
				console.error(e);
				error = t('admin.loadFailed');
			});
	});

	const people = $derived(
		new Set(groups.flatMap((g) => g.members.map((m) => m.legacyUid ?? `${g.id}/${m.id}`)))
	);
	const unlinked = $derived(
		new Set(
			groups.flatMap((g) =>
				g.members.filter((m) => !m.uid).map((m) => m.legacyUid ?? `${g.id}/${m.id}`)
			)
		)
	);
	const accountsWithoutGroup = $derived(accounts.filter((a) => a.memberships.length === 0));
</script>

<svelte:head><title>{t('home.admin')} · eSint</title></svelte:head>

<p>
	<a class="icon-link" href={resolve('/')} aria-label={t('nav.start')} title={t('nav.start')}>
		<Icon name="arrow-left" />
	</a>
</p>
<h1>{t('home.admin')}</h1>

<AdminGuard>
	{#if error}<p class="error">{error}</p>{/if}
	<ul class="tiles">
		<li>
			<a class="card tile" href={resolve('/admin/users')}>
				<strong>{loaded ? accounts.length : '…'}</strong>
				<span>{t('admin.users')}</span>
				{#if loaded && accountsWithoutGroup.length}
					<small>{t('admin.withoutGroup', { count: accountsWithoutGroup.length })}</small>
				{/if}
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/groups')}>
				<strong>{loaded ? groups.length : '…'}</strong>
				<span>{t('admin.groups')}</span>
				{#if loaded}<small>{t('admin.people', { count: people.size })}</small>{/if}
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/link')}>
				<strong>{loaded ? unlinked.size : '…'}</strong>
				<span>{t('admin.toLink')}</span>
				<small>{t('admin.toLinkHint')}</small>
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/migration')}>
				<strong>v2</strong>
				<span>{t('admin.migration')}</span>
				<small>{t('admin.migrationHint')}</small>
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/ai')}>
				<strong><Icon name="bulb" /></strong>
				<span>{t('admin.ai')}</span>
				<small>{t('admin.aiHint')}</small>
			</a>
		</li>
	</ul>
	<p class="info small">
		{t('admin.privacy')}
	</p>
</AdminGuard>

<style>
	h1 {
		color: var(--red);
	}
	.tiles {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.75rem;
	}
	.tile {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		text-decoration: none;
		color: var(--text);
		height: 100%;
	}
	.tile strong {
		font-size: 2rem;
		color: var(--red);
		line-height: 1.1;
	}
	.tile small,
	.small {
		color: var(--muted);
		font-size: 0.85rem;
	}
</style>
