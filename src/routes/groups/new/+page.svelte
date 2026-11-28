<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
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
			error = t('newGroup.failed');
			busy = false;
		}
	}
</script>

<svelte:head><title>{t('home.newGroup')} · eSint</title></svelte:head>

<p>
	<a class="icon-link" href={resolve('/')} aria-label={t('nav.start')} title={t('nav.start')}>
		<Icon name="arrow-left" />
	</a>
</p>
<h1>{t('home.newGroup')}</h1>

<form class="card stack" onsubmit={submit}>
	<label>
		{t('group.name')}
		<input required maxlength="60" placeholder={t('newGroup.placeholder')} bind:value={name} />
	</label>
	<label>
		{t('newGroup.description')}
		<input maxlength="500" bind:value={description} />
	</label>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<button type="submit" disabled={busy}>
		{busy ? t('newGroup.creating') : t('newGroup.create')}
	</button>
	<p class="info small">
		{t('newGroup.explain')}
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
