<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/Avatar.svelte';
	import ShareLink from '#lib/ShareLink.svelte';
	import { watchGroup, watchMembers } from '#lib/groups.js';
	import {
		INVITE_DAYS,
		createInvite,
		inviteUrl,
		revokeInvite,
		updateGroup,
		watchInvites,
		type Invite
	} from '#lib/membership.js';
	import type { Group, Member } from '#lib/model.js';
	import { me, session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null | undefined>(undefined);
	let members = $state<Member[]>([]);
	let invites = $state<Invite[]>([]);
	let error = $state('');

	$effect(() =>
		watchGroup(
			gid,
			(g) => (group = g),
			(e) => (error = e)
		)
	);
	$effect(() =>
		watchMembers(
			gid,
			(m) => (members = m),
			(e) => (error = e)
		)
	);

	const myMember = $derived(members.find((m) => m.uid === session.user?.uid));
	const isAdmin = $derived(myMember?.role === 'admin');
	$effect(() => {
		if (!isAdmin) return;
		return watchInvites(
			gid,
			(i) => (invites = i),
			(e) => (error = e)
		);
	});

	// --- group details ---
	let name = $state('');
	let description = $state('');
	let edited = false;
	$effect(() => {
		if (group && !edited) {
			name = group.name;
			description = group.description;
		}
	});
	let saving = $state(false);
	let saved = $state(false);
	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		saved = false;
		try {
			await updateGroup(gid, name, description);
			edited = false;
			saved = true;
		} catch (e) {
			console.error(e);
			error = 'Opslaan is niet gelukt.';
		} finally {
			saving = false;
		}
	}

	// --- invites ---
	let busy = $state<string | null>(null);
	let fresh = $state<{ url: string; forName: string | null } | null>(null);
	async function makeInvite(member: Member | null) {
		const who = me();
		if (!who || !group) return;
		busy = member?.id ?? 'group';
		error = '';
		try {
			const id = await createInvite(gid, group.name, who, member);
			fresh = { url: inviteUrl(id), forName: member?.displayName ?? null };
		} catch (e) {
			console.error(e);
			error = 'De link kon niet gemaakt worden.';
		} finally {
			busy = null;
		}
	}

	// Personal links whose member has been claimed can't be used any more: don't list them.
	const activeInvites = $derived(
		invites.filter((i) => !i.memberId || !members.find((m) => m.id === i.memberId)?.uid)
	);
	const unlinked = $derived(
		members.filter((m) => !m.uid).sort((a, b) => a.displayName.localeCompare(b.displayName))
	);
	const date = (d: Date) => d.toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' });
	const shareText = $derived(
		fresh?.forName
			? `Hier is je persoonlijke link voor eSint (${group?.name ?? ''}), als ${fresh.forName}:`
			: `Doe mee met ${group?.name ?? 'onze groep'} op eSint:`
	);
</script>

<svelte:head><title>Groep beheren · eSint</title></svelte:head>

<p><a href={resolve('/groups/[gid]', { gid })}>‹ Groep</a></p>
<h1>Groep beheren</h1>

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if group === undefined || (group && !myMember)}
	<p class="info">Laden…</p>
{:else if group === null}
	<p class="card">Deze groep bestaat niet (meer).</p>
{:else if !isAdmin}
	<p class="card">Alleen beheerders van de groep kunnen dit.</p>
{:else}
	<h2>Uitnodigen</h2>
	<div class="card stack">
		<p>
			Maak een link en deel die, bijvoorbeeld via WhatsApp. Wie hem opent, meldt zich aan en komt in
			de groep met een eigen verlanglijst. De link werkt {INVITE_DAYS} dagen.
		</p>
		<button type="button" disabled={busy !== null} onclick={() => makeInvite(null)}>
			{busy === 'group' ? 'Bezig…' : 'Nieuwe uitnodigingslink'}
		</button>
		{#if fresh}
			<p class="small">
				{fresh.forName ? `Persoonlijke link voor ${fresh.forName}:` : 'Uitnodigingslink:'}
			</p>
			<ShareLink url={fresh.url} title="eSint" text={shareText} />
		{/if}
	</div>

	{#if unlinked.length > 0}
		<h2>Leden zonder account ({unlinked.length})</h2>
		<p class="info small">
			Stuur iemand een persoonlijke link: wie die opent, wordt dat lid, met de verlanglijst en
			geschiedenis. Werkt één keer.
		</p>
		<ul class="list">
			{#each unlinked as m (m.id)}
				<li class="card row">
					<Avatar name={m.displayName} photoUrl={m.photoUrl} />
					<span class="grow">{m.displayName}</span>
					<button
						type="button"
						class="secondary"
						disabled={busy !== null}
						onclick={() => makeInvite(m)}
					>
						{busy === m.id ? 'Bezig…' : 'Persoonlijke link'}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>Actieve links ({activeInvites.length})</h2>
	{#if activeInvites.length === 0}
		<p class="info">Geen.</p>
	{/if}
	<ul class="list">
		{#each activeInvites as i (i.id)}
			<li class="card row">
				<div class="grow">
					<strong>{i.memberName ? `Voor ${i.memberName}` : 'Uitnodiging voor iedereen'}</strong>
					<p class="info small">Geldig tot {date(i.expiresAt)} · door {i.createdByName}</p>
				</div>
				<button type="button" class="secondary" onclick={() => revokeInvite(i.id)}>
					Intrekken
				</button>
			</li>
		{/each}
	</ul>

	<h2>Groep</h2>
	<form class="card stack" onsubmit={save}>
		<label>
			Naam
			<input required maxlength="60" bind:value={name} oninput={() => (edited = true)} />
		</label>
		<label>
			Beschrijving
			<input maxlength="500" bind:value={description} oninput={() => (edited = true)} />
		</label>
		<button type="submit" disabled={saving}>{saving ? 'Opslaan…' : 'Opslaan'}</button>
		{#if saved}<p class="info small" role="status">Opgeslagen.</p>{/if}
	</form>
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
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	p {
		margin: 0;
	}
	.list button {
		padding: 0.5rem 0.8rem;
		font-size: 0.85rem;
	}
</style>
