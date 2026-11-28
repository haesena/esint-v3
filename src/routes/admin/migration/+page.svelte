<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { formatDate, t, type MessageKey } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import { loadMigrationReport, type MigrationIssue, type MigrationReport } from '#lib/admin.js';
	import { session } from '#lib/session.svelte.js';

	let report = $state<MigrationReport | null | undefined>(undefined);
	let error = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		loadMigrationReport()
			.then((r) => (report = r))
			.catch((e: unknown) => {
				console.error(e);
				error = t('migration.loadFailed');
			});
	});

	const STAT_LABELS: Record<string, MessageKey> = {
		groups: 'migration.stat.groups',
		members: 'migration.stat.members',
		households: 'migration.stat.households',
		sharedHouseholds: 'migration.stat.sharedHouseholds',
		wishes: 'migration.stat.wishes',
		historyEntries: 'migration.stat.historyEntries',
		gifts: 'migration.stat.gifts',
		claims: 'migration.stat.claims',
		documents: 'migration.stat.documents',
		alreadyInV3: 'migration.stat.alreadyInV3'
	};

	function describe(i: MigrationIssue): string {
		const who = i.userName ?? (i.uid ? `${t('admin.unknownAccount')} (${i.uid.slice(0, 6)}…)` : '');
		switch (i.kind) {
			case 'empty-group':
				return t('migration.issue.emptyGroup');
			case 'non-member-list':
				return t('migration.issue.nonMemberList', { who, count: i.count });
			case 'non-member-gifts':
				return t('migration.issue.nonMemberGifts', { who, count: i.count });
			case 'missing-list':
				return t('migration.issue.missingList', { who });
			case 'hidden-wishes':
				return t('migration.issue.hiddenWishes', { who, count: i.count });
			case 'unknown-recipient':
				return t('migration.issue.unknownRecipient', { who: who || t('migration.unknownPerson') });
		}
	}

	const byGroup = $derived(
		Object.entries(Object.groupBy(report?.issues ?? [], (i) => i.groupName)).sort(([a], [b]) =>
			a.localeCompare(b)
		)
	);
	const fmt = (d: Date | null) =>
		d ? formatDate(d, { dateStyle: 'medium', timeStyle: 'short' }) : '?';
</script>

<svelte:head><title>{t('admin.migration')} · {t('home.admin')} · eSint</title></svelte:head>

<p>
	<a
		class="icon-link"
		href={resolve('/admin')}
		aria-label={t('home.admin')}
		title={t('home.admin')}
	>
		<Icon name="arrow-left" />
	</a>
</p>
<h1>{t('migration.title')}</h1>

<AdminGuard>
	{#if error}
		<p class="error">{error}</p>
	{:else if report === undefined}
		<p class="info">{t('common.loading')}</p>
	{:else if report === null}
		<p class="card info">
			{t('migration.noReport')}
		</p>
	{:else}
		<p class="info">
			{t('migration.lastRun', { date: fmt(report.createdAt) })} ·
			{report.mode === 'dry-run' ? t('migration.dryRun') : t('migration.realRun')}
		</p>

		<h2>{t('migration.counts')}</h2>
		<div class="card">
			<table>
				<tbody>
					{#each Object.entries(report.stats) as [key, value] (key)}
						<tr>
							<td>{key in STAT_LABELS ? t(STAT_LABELS[key]) : key}</td>
							<td class="num">{value}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<h2>{t('migration.issues', { count: report.issues.length })}</h2>
		{#if report.issues.length === 0}
			<p class="info">{t('common.none')}</p>
		{/if}
		{#each byGroup as [groupName, list] (groupName)}
			<h3>{groupName}</h3>
			<ul class="list">
				{#each list ?? [] as i, n (n)}
					<li class="card">
						<p>{describe(i)}</p>
						{#if i.inOwnGroupList !== null && (i.kind === 'non-member-list' || i.kind === 'non-member-gifts')}
							<p class="small" class:yes={i.inOwnGroupList}>
								{i.inOwnGroupList ? t('migration.inOwnList') : t('migration.notInOwnList')}
							</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/each}

		<h2>{t('migration.groupsCount', { count: report.groups.length })}</h2>
		<div class="card">
			<table>
				<thead>
					<tr>
						<th>{t('group.title')}</th>
						<th class="num">{t('migration.stat.members')}</th>
						<th class="num">{t('migration.stat.wishes')}</th>
						<th class="num">{t('migration.stat.gifts')}</th>
					</tr>
				</thead>
				<tbody>
					{#each [...report.groups].sort((a, b) => a.name.localeCompare(b.name)) as g (g.groupId)}
						<tr>
							<td>{g.name}</td>
							<td class="num">{g.members}</td>
							<td class="num">{g.wishes}</td>
							<td class="num">{g.gifts}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</AdminGuard>

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1.1rem;
		margin-top: 1.5rem;
	}
	h3 {
		font-size: 1rem;
		margin: 1rem 0 0.5rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	td,
	th {
		padding: 0.3rem 0;
		text-align: left;
		border-bottom: 1px solid var(--border);
	}
	tr:last-child td {
		border-bottom: none;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
		padding-left: 0.75rem;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.list p {
		margin: 0;
	}
	.small {
		font-size: 0.85rem;
		color: var(--muted);
		margin-top: 0.35rem !important;
	}
	.small.yes {
		color: var(--red-dark);
	}
</style>
