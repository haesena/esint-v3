<script lang="ts">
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
				error = 'Rapport kon niet geladen worden.';
			});
	});

	const STAT_LABELS: Record<string, string> = {
		groups: 'Groepen',
		members: 'Leden',
		households: 'Huishoudens',
		sharedHouseholds: 'waarvan koppels',
		wishes: 'Wensen',
		historyEntries: 'Oude versies van wensen',
		gifts: 'Cadeaus',
		claims: '"Genomen"-markeringen',
		documents: 'Documenten',
		alreadyInV3: 'Al in v3'
	};

	function describe(i: MigrationIssue): string {
		const who = i.userName ?? (i.uid ? `onbekend account (${i.uid.slice(0, 6)}…)` : '');
		switch (i.kind) {
			case 'empty-group':
				return 'Groep zonder leden: wordt overgeslagen.';
			case 'non-member-list':
				return `${who} staat niet in de ledenlijst, maar heeft een verlanglijst met ${i.count} wens(en). Wordt niet overgezet.`;
			case 'non-member-gifts':
				return `${who} staat niet in de ledenlijst, maar heeft ${i.count} cadeau(s) genomen. Wordt niet overgezet.`;
			case 'missing-list':
				return `${who} deelde een lijst die niet (meer) bestaat. Krijgt een eigen huishouden.`;
			case 'hidden-wishes':
				return `${who} heeft ${i.count} oude wens(en) op de eigen lijst van vóór het delen. Die waren in v2 al onzichtbaar en worden niet overgezet.`;
			case 'unknown-recipient':
				return `Een cadeau voor ${who || 'een onbekend persoon'}, die geen lid is. Wordt niet overgezet.`;
		}
	}

	const byGroup = $derived(
		Object.entries(Object.groupBy(report?.issues ?? [], (i) => i.groupName)).sort(([a], [b]) =>
			a.localeCompare(b)
		)
	);
	const fmt = (d: Date | null) =>
		d ? d.toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' }) : '?';
</script>

<svelte:head><title>Migratie · Beheer · eSint</title></svelte:head>

<p><a href={resolve('/admin')}>‹ Beheer</a></p>
<h1>Migratie v2</h1>

<AdminGuard>
	{#if error}
		<p class="error">{error}</p>
	{:else if report === undefined}
		<p class="info">Laden…</p>
	{:else if report === null}
		<p class="card info">
			Nog geen rapport. Start op GitHub de actie <strong>Admin tasks → migrate-dry-run</strong>.
		</p>
	{:else}
		<p class="info">
			Laatste run: {fmt(report.createdAt)} ·
			{report.mode === 'dry-run' ? 'proefrun (niets overgezet)' : 'echte migratie'}
		</p>

		<h2>Aantallen</h2>
		<div class="card">
			<table>
				<tbody>
					{#each Object.entries(report.stats) as [key, value] (key)}
						<tr>
							<td>{STAT_LABELS[key] ?? key}</td>
							<td class="num">{value}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<h2>Aandachtspunten ({report.issues.length})</h2>
		{#if report.issues.length === 0}
			<p class="info">Geen.</p>
		{/if}
		{#each byGroup as [groupName, list] (groupName)}
			<h3>{groupName}</h3>
			<ul class="list">
				{#each list ?? [] as i, n (n)}
					<li class="card">
						<p>{describe(i)}</p>
						{#if i.inOwnGroupList !== null && (i.kind === 'non-member-list' || i.kind === 'non-member-gifts')}
							<p class="small" class:yes={i.inOwnGroupList}>
								{i.inOwnGroupList
									? 'De groep stond nog in de eigen groepenlijst van deze persoon: in v2 zag die persoon de groep nog.'
									: 'De groep stond niet meer in de eigen groepenlijst: deze persoon had de groep verlaten.'}
							</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/each}

		<h2>Groepen ({report.groups.length})</h2>
		<div class="card">
			<table>
				<thead>
					<tr>
						<th>Groep</th><th class="num">Leden</th><th class="num">Wensen</th><th class="num">
							Cadeaus
						</th>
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
