<script lang="ts">
	import { resolve } from '$app/paths';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import Avatar from '#lib/Avatar.svelte';
	import { loadOverview, type AdminAccount } from '#lib/admin.js';
	import { session } from '#lib/session.svelte.js';

	let accounts = $state<AdminAccount[] | null>(null);
	let error = $state('');
	let filter = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		loadOverview()
			.then((o) => (accounts = o.accounts))
			.catch((e: unknown) => {
				console.error(e);
				error = 'Gebruikers konden niet geladen worden.';
			});
	});

	const shown = $derived(
		(accounts ?? []).filter((a) =>
			`${a.displayName} ${a.email ?? ''}`.toLowerCase().includes(filter.trim().toLowerCase())
		)
	);
</script>

<svelte:head><title>Gebruikers · Beheer · eSint</title></svelte:head>

<p><a href={resolve('/admin')}>‹ Beheer</a></p>
<h1>Gebruikers</h1>

<AdminGuard>
	{#if error}<p class="error">{error}</p>{/if}
	{#if accounts === null}
		<p class="info">Laden…</p>
	{:else}
		<label>
			Zoeken
			<input type="search" placeholder="Naam of e-mail" bind:value={filter} />
		</label>
		<p class="info small">{shown.length} van {accounts.length} accounts</p>
		<ul class="list">
			{#each shown as a (a.uid)}
				<li class="card row">
					<Avatar name={a.displayName} photoUrl={a.photoUrl} />
					<div class="grow">
						<strong>{a.displayName}</strong>
						{#if a.email}<p class="info small">{a.email}</p>{/if}
						{#if a.memberships.length === 0}
							<p class="small warn">Nog niet gekoppeld aan een groep</p>
						{:else}
							<ul class="groups">
								{#each a.memberships as m (m.groupId)}
									<li class="small">
										<a href={resolve('/admin/groups/[gid]', { gid: m.groupId })}>{m.groupName}</a>
										{#if m.memberName !== a.displayName}
											<span class="info">als {m.memberName}</span>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</div>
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
		margin: 0.5rem 0 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.row {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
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
	.groups {
		margin: 0.25rem 0 0;
		padding-left: 1.1rem;
	}
</style>
