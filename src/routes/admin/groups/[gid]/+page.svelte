<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import Avatar from '#lib/Avatar.svelte';
	import { loadHouseholds, loadOverview, type AdminAccount, type AdminGroup } from '#lib/admin.js';
	import type { Household } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<AdminGroup | null | undefined>(undefined);
	let accounts = $state<AdminAccount[]>([]);
	let households = $state<Household[]>([]);
	let error = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		const id = gid;
		Promise.all([loadOverview(), loadHouseholds(id)])
			.then(([o, h]) => {
				group = o.groups.find((g) => g.id === id) ?? null;
				accounts = o.accounts;
				households = h;
			})
			.catch((e: unknown) => {
				console.error(e);
				error = t('load.group');
			});
	});

	const account = (uid: string | null) => accounts.find((a) => a.uid === uid);
	const memberName = (mid: string) =>
		group?.members.find((m) => m.id === mid)?.displayName ?? '(onbekend)';
	const sortedMembers = $derived(
		[...(group?.members ?? [])].sort((a, b) => a.displayName.localeCompare(b.displayName))
	);
	const isMine = $derived(group?.members.some((m) => m.uid === session.user?.uid) ?? false);
</script>

<svelte:head>
	<title>{group?.name ?? t('group.title')} · {t('home.admin')} · eSint</title>
</svelte:head>

<p>
	<a
		class="icon-link"
		href={resolve('/admin/groups')}
		aria-label={t('admin.allGroups')}
		title={t('admin.allGroups')}
	>
		<Icon name="arrow-left" />
	</a>
</p>

<AdminGuard>
	{#if error}
		<p class="error">{error}</p>
	{:else if group === undefined}
		<p class="info">{t('common.loading')}</p>
	{:else if group === null}
		<p class="card">{t('group.notFound')}</p>
	{:else}
		<h1>{group.name}</h1>
		{#if group.description}<p class="info">{group.description}</p>{/if}
		{#if isMine}
			<p><a href={resolve('/groups/[gid]', { gid })}>{t('admin.openAsMember')}</a></p>
		{/if}

		<h2>{t('admin.membersCount', { count: group.members.length })}</h2>
		<ul class="list">
			{#each sortedMembers as m (m.id)}
				{@const acc = account(m.uid)}
				<li class="card row">
					<Avatar name={m.displayName} photoUrl={m.photoUrl} />
					<div class="grow">
						<strong>{m.displayName}</strong>
						{#if m.role === 'admin'}<span class="badge">{t('admin.roleAdmin')}</span>{/if}
						<p class="small" class:warn={!m.uid}>
							{#if m.uid}
								→ {acc
									? `${acc.displayName}${acc.email ? ` (${acc.email})` : ''}`
									: t('admin.account')}
							{:else}
								{t('admin.notLinked')}
							{/if}
						</p>
					</div>
				</li>
			{/each}
		</ul>
		{#if group.members.some((m) => !m.uid)}
			<p><a class="button secondary" href={resolve('/admin/link')}>{t('admin.linkMembers')}</a></p>
		{/if}

		<h2>{t('admin.householdsCount', { count: households.length })}</h2>
		<ul class="list">
			{#each households as h (h.id)}
				<li class="card">
					<strong>{h.name}</strong>
					<p class="info small">
						{t('admin.householdLine', {
							list: h.listName,
							members: h.memberIds.map(memberName).join(', ')
						})}
					</p>
				</li>
			{/each}
		</ul>
	{/if}
</AdminGuard>

<style>
	h1 {
		color: var(--red);
		margin-bottom: 0.25rem;
	}
	h2 {
		font-size: 1.1rem;
		margin-top: 1.5rem;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.row {
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.grow {
		flex: 1;
		min-width: 0;
		word-break: break-word;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	.warn {
		color: var(--red-dark);
	}
	.badge {
		font-size: 0.7rem;
		font-weight: 700;
		color: #fff;
		background: var(--red);
		border-radius: 999px;
		padding: 0.05rem 0.45rem;
		margin-left: 0.4rem;
		vertical-align: middle;
	}
</style>
