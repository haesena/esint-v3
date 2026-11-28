<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.js';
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

<svelte:head><title>{t('reset.title')} · eSint</title></svelte:head>

<h1>{t('reset.title')}</h1>

{#if sent}
	<div class="card stack">
		<p>
			{t('reset.sent', { email })}
		</p>
		<a class="button" href={resolve(`/login?${page.url.searchParams.toString()}`)}>
			{t('reset.back')}
		</a>
	</div>
{:else}
	<form class="card stack" onsubmit={submit}>
		<label>
			{t('auth.email')}
			<input type="email" autocomplete="email" required bind:value={email} />
		</label>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button type="submit" disabled={busy}>{busy ? t('common.busy') : t('reset.submit')}</button>
		<p class="info">
			<a href={resolve(`/login?${page.url.searchParams.toString()}`)}>{t('reset.back')}</a>
		</p>
	</form>
{/if}

<style>
	h1 {
		color: var(--red);
	}
</style>
