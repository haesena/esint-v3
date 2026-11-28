<script lang="ts">
	import { t } from './i18n/index.svelte';
	import { normalizeUrl, type WishInput } from './wishes';

	let {
		initial = { name: '', url: '', urlTitle: '' },
		submitLabel,
		onsave,
		oncancel
	}: {
		initial?: WishInput;
		submitLabel: string;
		onsave: (input: WishInput) => Promise<void>;
		oncancel: () => void;
	} = $props();

	// Copy once: the form edits its own state, not the wish shown in the list.
	// svelte-ignore state_referenced_locally
	let name = $state(initial.name);
	// svelte-ignore state_referenced_locally
	let url = $state(initial.url);
	// svelte-ignore state_referenced_locally
	let urlTitle = $state(initial.urlTitle);
	let busy = $state(false);
	let error = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!name.trim()) return;
		if (url.trim() && !normalizeUrl(url)) {
			error = t('wish.invalidLink');
			return;
		}
		busy = true;
		error = '';
		try {
			await onsave({ name, url, urlTitle });
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
			busy = false;
		}
	}
</script>

<form class="stack" onsubmit={submit}>
	<label>
		{t('wish.name')}
		<input required maxlength="200" bind:value={name} />
	</label>
	<label>
		{t('wish.link')}
		<input
			type="text"
			inputmode="url"
			autocomplete="url"
			placeholder="https://…"
			maxlength="2048"
			bind:value={url}
		/>
	</label>
	{#if url.trim()}
		<label>
			{t('wish.linkTitle')}
			<input maxlength="200" placeholder={t('wish.linkTitlePlaceholder')} bind:value={urlTitle} />
		</label>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<div class="buttons">
		<button type="submit" disabled={busy}>{busy ? t('common.saving') : submitLabel}</button>
		<button type="button" class="secondary" disabled={busy} onclick={oncancel}>
			{t('common.cancel')}
		</button>
	</div>
</form>

<style>
	.buttons {
		display: flex;
		gap: 0.5rem;
	}
	.buttons button {
		flex: 1;
	}
</style>
