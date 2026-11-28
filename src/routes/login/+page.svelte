<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import GoogleIcon from '#lib/GoogleIcon.svelte';
	import { signInWithEmail, signInWithGoogle } from '#lib/auth.js';
	import { authErrorMessage } from '#lib/auth-errors.js';

	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');

	// Links below keep ?redirect=, so an invite link still lands on the invite after sign-up.

	async function run(action: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await action();
			// The layout navigates away once the login state changes.
		} catch (e) {
			error = authErrorMessage(e);
			busy = false;
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		void run(() => signInWithEmail(email, password));
	}
</script>

<svelte:head><title>{t('login.title')} · eSint</title></svelte:head>

<section class="intro">
	<img src="/icons/android-chrome-192x192.png" alt="" width="88" height="88" />
	<h1>eSint</h1>
	<p class="info">{t('login.tagline')}</p>
</section>

<div class="card stack">
	<button class="secondary" type="button" disabled={busy} onclick={() => run(signInWithGoogle)}>
		<GoogleIcon />
		{t('login.google')}
	</button>

	<div class="divider">{t('login.orEmail')}</div>

	<form class="stack" onsubmit={submit}>
		<label>
			{t('auth.email')}
			<input type="email" autocomplete="email" required bind:value={email} />
		</label>
		<label>
			{t('auth.password')}
			<input type="password" autocomplete="current-password" required bind:value={password} />
		</label>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button type="submit" disabled={busy}>{busy ? t('common.busy') : t('login.submit')}</button>
	</form>

	<p class="links">
		<a href={resolve(`/reset-password?${page.url.searchParams.toString()}`)}>
			{t('login.forgot')}
		</a>
		<a href={resolve(`/signup?${page.url.searchParams.toString()}`)}>{t('login.newAccount')}</a>
	</p>
</div>

<style>
	.intro {
		text-align: center;
		margin-bottom: 1.5rem;
	}
	h1 {
		color: var(--red);
		margin: 0.25rem 0;
	}
	.links {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.25rem 0 0;
		font-size: 0.9rem;
	}
</style>
