<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		claimWithInvite,
		getInvite,
		isMemberOf,
		isUsable,
		joinWithInvite,
		type Invite
	} from '#lib/membership.js';
	import { me, session } from '#lib/session.svelte.js';

	const id = $derived(page.params.id ?? '');
	let invite = $state<Invite | null | undefined>(undefined);
	let alreadyMember = $state(false);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		const uid = session.user?.uid;
		if (!uid) return;
		invite = undefined;
		getInvite(id)
			.then(async (i) => {
				invite = i;
				if (i) alreadyMember = await isMemberOf(i.groupId, uid);
			})
			.catch((e: unknown) => {
				console.error(e);
				invite = null;
			});
	});

	async function accept() {
		const who = me();
		if (!who || !invite) return;
		busy = true;
		error = '';
		try {
			if (invite.memberId) await claimWithInvite(invite, who.uid);
			else await joinWithInvite(invite, who);
			await goto(resolve('/groups/[gid]', { gid: invite.groupId }));
		} catch (e) {
			console.error(e);
			error = invite.memberId
				? 'Dit lukte niet. Misschien is de link al gebruikt; vraag een nieuwe aan de beheerder.'
				: 'Dit lukte niet. Misschien is de link verlopen of ingetrokken; vraag een nieuwe aan de beheerder.';
			busy = false;
		}
	}
</script>

<svelte:head><title>Uitnodiging · eSint</title></svelte:head>

<h1>Uitnodiging</h1>

{#if invite === undefined}
	<p class="info">Laden…</p>
{:else if invite === null}
	<p class="card">Deze uitnodiging bestaat niet. Controleer de link of vraag een nieuwe.</p>
{:else if alreadyMember}
	<div class="card stack">
		<p>Je bent al lid van <strong>{invite.groupName}</strong>.</p>
		<a class="button" href={resolve('/groups/[gid]', { gid: invite.groupId })}>Naar de groep</a>
	</div>
{:else if !isUsable(invite)}
	<p class="card">
		Deze uitnodiging voor <strong>{invite.groupName}</strong> is
		{invite.revoked ? 'ingetrokken' : 'verlopen'}. Vraag {invite.createdByName} om een nieuwe link.
	</p>
{:else}
	<div class="card stack">
		{#if invite.memberId}
			<p>
				{invite.createdByName} nodigt je uit in <strong>{invite.groupName}</strong> als
				<strong>{invite.memberName}</strong>.
			</p>
			<p class="info small">
				Je neemt de plaats in van {invite.memberName}, met de verlanglijst en geschiedenis. Ben jij
				niet {invite.memberName}? Gebruik deze link dan niet.
			</p>
			<button type="button" disabled={busy} onclick={accept}>
				{busy ? 'Bezig…' : `Ik ben ${invite.memberName}`}
			</button>
		{:else}
			<p>{invite.createdByName} nodigt je uit voor <strong>{invite.groupName}</strong>.</p>
			<p class="info small">
				Je komt in de groep als <strong>{session.name}</strong> met een eigen verlanglijst.
			</p>
			<button type="button" disabled={busy} onclick={accept}>{busy ? 'Bezig…' : 'Doe mee'}</button>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</div>
{/if}

<style>
	h1 {
		color: var(--red);
	}
	.small {
		font-size: 0.85rem;
	}
	p {
		margin: 0;
	}
</style>
