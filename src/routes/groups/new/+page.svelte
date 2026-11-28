<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createGroup } from '#lib/membership.js';
	import { me } from '#lib/session.svelte.js';

	let name = $state('');
	let description = $state('');
	let busy = $state(false);
	let error = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const who = me();
		if (!who || !name.trim()) return;
		busy = true;
		error = '';
		try {
			const gid = await createGroup(who, name, description);
			await goto(resolve('/groups/[gid]/manage', { gid }));
		} catch (e) {
			console.error(e);
			error = 'De groep kon niet aangemaakt worden. Probeer opnieuw.';
			busy = false;
		}
	}
</script>

<svelte:head><title>Nieuwe groep · eSint</title></svelte:head>

<p><a href={resolve('/')}>‹ Start</a></p>
<h1>Nieuwe groep</h1>

<form class="card stack" onsubmit={submit}>
	<label>
		Naam
		<input required maxlength="60" placeholder="Familie Sinterklaas 2026" bind:value={name} />
	</label>
	<label>
		Beschrijving (optioneel)
		<input maxlength="500" bind:value={description} />
	</label>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<button type="submit" disabled={busy}>{busy ? 'Aanmaken…' : 'Groep aanmaken'}</button>
	<p class="info small">
		Je wordt beheerder van de groep en krijgt je eigen verlanglijst. Daarna kun je mensen
		uitnodigen.
	</p>
</form>

<style>
	h1 {
		color: var(--red);
	}
	.small {
		font-size: 0.85rem;
	}
</style>
