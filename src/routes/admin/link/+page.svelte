<script lang="ts">
	import { resolve } from '$app/paths';
	import Avatar from '#lib/Avatar.svelte';
	import {
		linkPerson,
		loadGroupAccounts,
		loadLinkData,
		unlinkPerson,
		type LegacyPerson
	} from '#lib/admin.js';
	import type { Account } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	type AccountRow = Account & { email: string | null };

	let people = $state<LegacyPerson[]>([]);
	let accounts = $state<AccountRow[]>([]);
	let loading = $state(true);
	let error = $state('');
	let busy = $state<string | null>(null);
	let choice = $state<Record<string, string>>({});

	async function load() {
		loading = true;
		error = '';
		try {
			({ people, accounts } = await loadLinkData());
		} catch (e) {
			console.error(e);
			error = 'Gegevens konden niet geladen worden. Ben je superadmin? Meld je af en weer aan.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (session.isSuper) void load();
	});

	const linkedUids = $derived(new Set(people.map((p) => p.linkedUid).filter(Boolean)));
	const unlinked = $derived(people.filter((p) => !p.linkedUid));
	const linked = $derived(people.filter((p) => p.linkedUid));
	const freeAccounts = $derived(accounts.filter((a) => !linkedUids.has(a.uid)));
	const accountLabel = (a: AccountRow | undefined) =>
		a ? `${a.displayName}${a.email ? ` (${a.email})` : ''}` : 'onbekend account';

	async function run(key: string, action: () => Promise<void>) {
		busy = key;
		error = '';
		try {
			await action();
			await load();
		} catch (e) {
			console.error(e);
			error = e instanceof Error ? e.message : 'Er ging iets mis.';
		} finally {
			busy = null;
		}
	}

	const link = (p: LegacyPerson) =>
		run(p.legacyUid, async () => {
			const uid = choice[p.legacyUid];
			if (!uid) throw new Error('Kies eerst een account.');
			await linkPerson(p, uid, await loadGroupAccounts());
		});
</script>

<svelte:head><title>Leden koppelen · eSint</title></svelte:head>

<p><a href={resolve('/admin')}>‹ Beheer</a></p>
<h1>Leden koppelen</h1>

{#if !session.isSuper}
	<p class="card">
		Deze pagina is alleen voor de superadmin. Kreeg je net die rol? Meld je dan af en weer aan.
	</p>
{:else}
	<p class="info">
		Koppel elke persoon uit eSint v2 aan het nieuwe account waarmee die persoon zich aanmeldt. Hun
		groepen, verlanglijst en cadeaus gaan dan mee. Je ziet hier geen wensen of cadeaus.
	</p>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	{#if loading}
		<p class="info">Laden…</p>
	{:else}
		<h2>Nog te koppelen ({unlinked.length})</h2>
		{#if unlinked.length === 0}
			<p class="info">Iedereen is gekoppeld.</p>
		{/if}
		<ul class="list">
			{#each unlinked as p (p.legacyUid)}
				<li class="card stack">
					<div class="person">
						<Avatar name={p.displayName} photoUrl={p.photoUrl} />
						<div>
							<strong>{p.displayName}</strong>
							<p class="info small">{p.groupNames.join(', ')}</p>
						</div>
					</div>
					<label>
						Account
						<select bind:value={choice[p.legacyUid]}>
							<option value="">Kies een account…</option>
							{#each freeAccounts as a (a.uid)}
								<option value={a.uid}>{accountLabel(a)}</option>
							{/each}
						</select>
					</label>
					<button type="button" disabled={busy !== null} onclick={() => link(p)}>
						{busy === p.legacyUid ? 'Koppelen…' : 'Koppelen'}
					</button>
				</li>
			{/each}
		</ul>
		{#if freeAccounts.length === 0 && unlinked.length > 0}
			<p class="info small">
				Geen vrije accounts. Laat de persoon zich eerst één keer aanmelden in eSint.
			</p>
		{/if}

		<h2>Gekoppeld ({linked.length})</h2>
		<ul class="list">
			{#each linked as p (p.legacyUid)}
				<li class="card person">
					<Avatar name={p.displayName} photoUrl={p.photoUrl} />
					<div class="grow">
						<strong>{p.displayName}</strong>
						<p class="info small">→ {accountLabel(accounts.find((a) => a.uid === p.linkedUid))}</p>
					</div>
					<button
						type="button"
						class="secondary"
						disabled={busy !== null}
						onclick={() => run(p.legacyUid, () => unlinkPerson(p))}
					>
						Ontkoppel
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/if}

<style>
	h1 {
		color: var(--red);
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
	.person {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.grow {
		flex: 1;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	select {
		font: inherit;
		padding: 0.6rem;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: #fff;
	}
</style>
