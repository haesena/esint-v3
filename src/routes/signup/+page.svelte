<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { signUpWithEmail } from '#lib/auth.js';
	import { authErrorMessage } from '#lib/auth-errors.js';
	import { MAX_NAME_LENGTH } from '#lib/profile.js';

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) {
			error = 'Vul je naam in.';
			return;
		}
		busy = true;
		error = '';
		try {
			await signUpWithEmail(trimmed, email, password);
		} catch (e) {
			error = authErrorMessage(e);
			busy = false;
		}
	}
</script>

<svelte:head><title>Account maken · eSint</title></svelte:head>

<h1>Account maken</h1>

<form class="card stack" onsubmit={submit}>
	<label>
		Naam (zoals de familie je kent)
		<input autocomplete="given-name" maxlength={MAX_NAME_LENGTH} required bind:value={name} />
	</label>
	<label>
		E-mailadres
		<input type="email" autocomplete="email" required bind:value={email} />
	</label>
	<label>
		Wachtwoord (minstens 6 tekens)
		<input
			type="password"
			autocomplete="new-password"
			minlength="6"
			required
			bind:value={password}
		/>
	</label>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<button type="submit" disabled={busy}>{busy ? 'Bezig…' : 'Account maken'}</button>
	<p class="info">
		Heb je al een account? <a href={resolve(`/login?${page.url.searchParams.toString()}`)}>
			Aanmelden
		</a>
	</p>
</form>

<style>
	h1 {
		color: var(--red);
	}
</style>
