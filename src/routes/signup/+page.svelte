<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.js';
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
			error = t('signup.nameRequired');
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

<svelte:head><title>{t('signup.title')} · eSint</title></svelte:head>

<h1>{t('signup.title')}</h1>

<form class="card stack" onsubmit={submit}>
	<label>
		{t('signup.name')}
		<input autocomplete="given-name" maxlength={MAX_NAME_LENGTH} required bind:value={name} />
	</label>
	<label>
		{t('auth.email')}
		<input type="email" autocomplete="email" required bind:value={email} />
	</label>
	<label>
		{t('signup.password')}
		<input
			type="password"
			autocomplete="new-password"
			minlength="6"
			required
			bind:value={password}
		/>
	</label>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<button type="submit" disabled={busy}>{busy ? t('common.busy') : t('signup.title')}</button>
	<p class="info">
		{t('signup.haveAccount')}
		<a href={resolve(`/login?${page.url.searchParams.toString()}`)}>{t('login.submit')}</a>
	</p>
</form>

<style>
	h1 {
		color: var(--red);
	}
</style>
