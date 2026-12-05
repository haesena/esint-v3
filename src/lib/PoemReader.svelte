<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import IconButton from './IconButton.svelte';
	import { t } from './i18n/index.svelte';
	import { stanzas } from './poems';
	import { printPoem } from './print.svelte';

	/** Full-screen reading mode for reading a poem aloud: big text, one stanza at a time. */
	let {
		title,
		text,
		heading,
		signature,
		tools,
		onclose
	}: {
		title: string;
		text: string;
		/** e.g. "Voor Lucas" */
		heading: string;
		/** e.g. "Sint" */
		signature: string;
		/** Extra buttons in the header (e.g. the scan, edit in the archive). */
		tools?: Snippet;
		onclose: () => void;
	} = $props();

	const parts = $derived(stanzas(text));
	let index = $state(0);
	const last = $derived(Math.max(parts.length - 1, 0));
	const next = () => (index = Math.min(index + 1, last));
	const prev = () => (index = Math.max(index - 1, 0));

	function onkey(e: KeyboardEvent) {
		if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') next();
		else if (e.key === 'ArrowLeft' || e.key === 'PageUp') prev();
		else if (e.key === 'Escape') onclose();
	}

	// Keep the screen on while reading (where the browser supports it).
	onMount(() => {
		let lock: WakeLockSentinel | null = null;
		navigator.wakeLock
			?.request('screen')
			.then((l) => (lock = l))
			.catch(() => undefined);
		return () => void lock?.release().catch(() => undefined);
	});
</script>

<svelte:window onkeydown={onkey} />

<div class="reader" role="dialog" aria-modal="true" aria-label={title || heading}>
	<header>
		<span class="heading">{heading}</span>
		<span class="tools">
			{@render tools?.()}
			<IconButton
				icon="printer"
				label={t('poems.print')}
				onclick={() => printPoem({ title, text, heading, signature })}
			/>
			<IconButton icon="x" label={t('poems.closeReader')} onclick={onclose} />
		</span>
	</header>

	<button class="page" type="button" onclick={next} aria-label={t('poems.nextStanza')}>
		{#if index === 0 && title}<h2>{title}</h2>{/if}
		<p class="stanza">{parts[index] ?? ''}</p>
		{#if index === last}<p class="signature">{signature}</p>{/if}
	</button>

	<footer>
		<IconButton
			variant="secondary"
			icon="chevron-left"
			label={t('poems.prevStanza')}
			disabled={index === 0}
			onclick={prev}
		/>
		<span class="count">{parts.length ? index + 1 : 0} / {parts.length}</span>
		<IconButton
			variant="primary"
			icon="chevron-right"
			label={t('poems.nextStanza')}
			disabled={index >= last}
			onclick={next}
		/>
	</footer>
</div>

<style>
	.reader {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		color: var(--text);
		padding: 1rem;
	}
	header,
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	.tools {
		display: flex;
		gap: 0.25rem;
	}
	.heading {
		font-weight: 700;
		color: var(--red);
	}
	.page {
		all: unset;
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		cursor: pointer;
		overflow-y: auto;
		padding: 1rem 0.5rem;
	}
	h2 {
		margin: 0 0 1rem;
		font-size: 1.4rem;
		color: var(--red);
	}
	.stanza {
		margin: 0;
		white-space: pre-wrap;
		font-size: clamp(1.4rem, 5.5vw, 2.4rem);
		line-height: 1.45;
		font-family: Georgia, 'Times New Roman', serif;
	}
	.signature {
		margin: 1.5rem 0 0;
		text-align: right;
		font-style: italic;
		font-size: 1.3rem;
		font-family: Georgia, 'Times New Roman', serif;
	}
	.count {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
</style>
