<script lang="ts">
	import { resolve } from '$app/paths';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import MemberAvatars from '#lib/MemberAvatars.svelte';
	import { loadOverview, type AdminGroup } from '#lib/admin.js';
	import { session } from '#lib/session.svelte.js';

	let groups = $state<AdminGroup[] | null>(null);
	let error = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		loadOverview()
			.then((o) => (groups = o.groups))
			.catch((e: unknown) => {
				console.error(e);
				error = 'Groepen konden niet geladen worden.';
			});
	});

	const isMine = (g: AdminGroup) => g.members.some((m) => m.uid === session.user?.uid);
</script>

<svelte:head><title>Groepen · Beheer · eSint</title></svelte:head>

<p><a href={resolve('/admin')}>‹ Beheer</a></p>
<h1>Alle groepen</h1>

<AdminGuard>
	{#if error}<p class="error">{error}</p>{/if}
	{#if groups === null}
		<p class="info">Laden…</p>
	{:else if groups.length === 0}
		<p class="card info">Nog geen groepen. Start de migratie of maak een groep aan.</p>
	{:else}
		<ul class="list">
			{#each groups as g (g.id)}
				{@const linked = g.members.filter((m) => m.uid).length}
				<li>
					<a class="card row" href={resolve('/admin/groups/[gid]', { gid: g.id })}>
						<div class="grow">
							<strong>{g.name}</strong>
							<p class="info small">
								{g.members.length} leden · {linked} gekoppeld
								{#if g.legacy}· uit v2{/if}
								{#if isMine(g)}· jij bent lid{/if}
							</p>
						</div>
						<MemberAvatars members={g.members.slice(0, 6)} />
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</AdminGuard>

<style>
	h1 {
		color: var(--red);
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
		align-items: center;
		gap: 0.75rem;
		text-decoration: none;
		color: var(--text);
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
</style>
