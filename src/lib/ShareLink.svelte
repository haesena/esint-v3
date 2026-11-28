<script lang="ts">
	import IconButton from './IconButton.svelte';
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
	{#if canShare}
		<IconButton variant="primary" icon="share" label={t('share.share')} onclick={share} />
	{/if}
	<IconButton
		variant="secondary"
		icon={copied ? 'check' : 'copy'}
		label={copied ? t('share.copied') : t('share.copy')}
		onclick={copy}
	/>
	<span class="sr-only" role="status">{copied ? t('share.copied') : ''}</span>
</div>

<style>
	.share {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	input {
		font-size: 0.85rem;
		flex: 1;
		min-width: 0;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}
</style>
