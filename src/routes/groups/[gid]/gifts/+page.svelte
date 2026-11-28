<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import { ARCHIVE_EVENT_ID, type Gift, type Household, type Member } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let gifts = $state<Gift[] | null>(null);
	let error = $state('');

	$effect(() =>
		watchMembers(
			gid,
			(m) => (members = m),
			(e) => (error = e)
		)
	);
	$effect(() =>
		watchHouseholds(
			gid,
			(h) => (households = h),
			(e) => (error = e)
		)
	);

	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	$effect(() => {
		if (!me) return;
		return watchOurGifts(
			gid,
			ARCHIVE_EVENT_ID,
			me.householdId,
			(g) => (gifts = g),
			(e) => (error = e)
		);
	});

	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';
	const grouped = $derived(
		Object.entries(Object.groupBy(gifts ?? [], (g) => g.recipientHouseholdId)).sort(([a], [b]) =>
			householdName(a).localeCompare(householdName(b))
		)
	);
</script>

<svelte:head><title>Onze cadeaus · eSint</title></svelte:head>

<p><a href={resolve('/groups/[gid]', { gid })}>‹ Groep</a></p>
<h1>Onze cadeaus</h1>
<p class="info">Archief uit eSint v2. Alleen jullie huishouden ziet deze lijst.</p>

{#if error}
	<p class="error">{error}</p>
{:else if gifts === null}
	<p class="info">Laden…</p>
{:else if gifts.length === 0}
	<p class="card info">Geen cadeaus in het archief.</p>
{:else}
	{#each grouped as [recipient, list] (recipient)}
		<h2>Voor {householdName(recipient)}</h2>
		<ul class="card list">
			{#each list ?? [] as g (g.id)}
				<li>
					{g.name}
					{#if g.manual}<span class="info small"> (zelf toegevoegd)</span>{/if}
					{#if g.deletedByOwner}<span class="info small"> (wens later verwijderd)</span>{/if}
				</li>
			{/each}
		</ul>
	{/each}
{/if}

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1rem;
		margin: 1.25rem 0 0.5rem;
	}
	.list {
		margin: 0;
		padding-left: 2rem;
	}
	.small {
		font-size: 0.85rem;
	}
</style>
