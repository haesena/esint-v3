<script lang="ts">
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
				error = 'Overzicht kon niet geladen worden.';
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

<svelte:head><title>Beheer · eSint</title></svelte:head>

<p><a href={resolve('/')}>‹ Start</a></p>
<h1>Beheer</h1>

<AdminGuard>
	{#if error}<p class="error">{error}</p>{/if}
	<ul class="tiles">
		<li>
			<a class="card tile" href={resolve('/admin/users')}>
				<strong>{loaded ? accounts.length : '…'}</strong>
				<span>Gebruikers</span>
				{#if loaded && accountsWithoutGroup.length}
					<small>{accountsWithoutGroup.length} zonder groep</small>
				{/if}
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/groups')}>
				<strong>{loaded ? groups.length : '…'}</strong>
				<span>Groepen</span>
				{#if loaded}<small>{people.size} personen</small>{/if}
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/link')}>
				<strong>{loaded ? unlinked.size : '…'}</strong>
				<span>Te koppelen</span>
				<small>v2-leden → account</small>
			</a>
		</li>
		<li>
			<a class="card tile" href={resolve('/admin/migration')}>
				<strong>v2</strong>
				<span>Migratie</span>
				<small>rapport met namen</small>
			</a>
		</li>
	</ul>
	<p class="info small">
		Als superadmin zie je gebruikers, groepen, leden en huishoudens, maar nooit wensen, cadeaus of
		wat er genomen is.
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
