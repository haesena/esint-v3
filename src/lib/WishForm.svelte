<script lang="ts">
	import IconButton from './IconButton.svelte';
	import { t } from './i18n/index.svelte';
	import { normalizeUrl, type WishInput } from './wishes';

	let {
		initial = { name: '', url: '', urlTitle: '', forWhom: '' },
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
	// svelte-ignore state_referenced_locally
	let forWhom = $state(initial.forWhom);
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
			await onsave({ name, url, urlTitle, forWhom });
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
		{t('wish.forWhom')}
		<input maxlength="60" placeholder={t('wish.forWhomPlaceholder')} bind:value={forWhom} />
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
		<IconButton
			type="submit"
			variant="primary"
			icon="check"
			label={submitLabel}
			disabled={busy}
			aria-busy={busy}
		/>
		<IconButton
			variant="secondary"
			icon="x"
			label={t('common.cancel')}
			disabled={busy}
			onclick={oncancel}
		/>
	</div>
</form>

<style>
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
