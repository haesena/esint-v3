<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { resetPassword } from '#lib/auth.js';
	import { authErrorMessage } from '#lib/auth-errors.js';

	let email = $state('');
	let busy = $state(false);
	let error = $state('');
	let sent = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		error = '';
		try {
			await resetPassword(email);
			sent = true;
		} catch (e) {
			error = authErrorMessage(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Wachtwoord vergeten · eSint</title></svelte:head>

<h1>Wachtwoord vergeten</h1>

{#if sent}
	<div class="card stack">
		<p>
			Als er een account bestaat voor <strong>{email}</strong>, krijg je zo een e-mail met een link
			om een nieuw wachtwoord te kiezen. Kijk ook even in je spam.
		</p>
		<a class="button" href={resolve(`/login?${page.url.searchParams.toString()}`)}>
			Terug naar aanmelden
		</a>
	</div>
{:else}
	<form class="card stack" onsubmit={submit}>
		<label>
			E-mailadres
			<input type="email" autocomplete="email" required bind:value={email} />
		</label>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button type="submit" disabled={busy}>{busy ? 'Bezig…' : 'Stuur me een link'}</button>
		<p class="info">
			<a href={resolve(`/login?${page.url.searchParams.toString()}`)}>Terug naar aanmelden</a>
		</p>
	</form>
{/if}

<style>
	h1 {
		color: var(--red);
	}
</style>
