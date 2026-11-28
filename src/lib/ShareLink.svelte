<script lang="ts">
	import { t } from './i18n/index.svelte';
	let { url, title, text }: { url: string; title: string; text: string } = $props();
	let copied = $state(false);
	const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

	async function copy() {
		try {
			await navigator.clipboard.writeText(url);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}

	function share() {
		navigator.share({ title, text, url }).catch(() => {
			// cancelled by the user
		});
	}
</script>

<div class="share">
	<input
		readonly
		value={url}
		aria-label={t('share.link')}
		onfocus={(e) => e.currentTarget.select()}
	/>
	<div class="buttons">
		{#if canShare}
			<button type="button" onclick={share}>{t('share.share')}</button>
		{/if}
		<button type="button" class="secondary" onclick={copy}>
			{copied ? t('share.copied') : t('share.copy')}
		</button>
	</div>
</div>

<style>
	.share {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	input {
		font-size: 0.85rem;
	}
	.buttons {
		display: flex;
		gap: 0.5rem;
	}
	.buttons button {
		flex: 1;
	}
</style>
