<script lang="ts">
	import { untrack } from 'svelte';
	import { FunctionsError } from 'firebase/functions';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';
	import { t } from './i18n/index.svelte';
	import type { PoemLanguage } from './language';
	import { askHint, lastWordBefore, stanzaAt, type HintKind } from './poems';
	import { prepareScan, readScan, scanUrl, type Original, type Scan } from './scans';

	/**
	 * Writing a poem, the same for this year's poems and the archive: the text, a scan of a printed
	 * poem (photo or PDF: read into text, kept to see the original), full-screen writing and the
	 * rhyme helper (clues when you're stuck, never whole lines).
	 */
	let {
		gid,
		text = $bindable(),
		title = $bindable(),
		helping = $bindable(false),
		scan = $bindable(null),
		original = null,
		lang,
		gift = '',
		forWhom = '',
		heading = '',
		status = '',
		onchange
	}: {
		gid: string;
		text: string;
		title: string;
		/** The rhyme helper is open (toggled from the page header). */
		helping?: boolean;
		/** A scan chosen but not stored yet: the page stores it when saving. */
		scan?: Scan | null;
		/** The stored scan of this poem. */
		original?: Original | null;
		/** Language of the poem: the hints are written in it. */
		lang: PoemLanguage;
		gift?: string;
		forWhom?: string;
		/** Title in full-screen mode, e.g. "Voor Lucas". */
		heading?: string;
		/** Save status shown in full-screen mode. */
		status?: string;
		onchange?: () => void;
	} = $props();

	// --- scan → text ---
	let cameraEl = $state<HTMLInputElement>();
	let fileEl = $state<HTMLInputElement>();
	let reading = $state(false);
	let scanError = $state('');

	async function fileChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		reading = true;
		scanError = '';
		try {
			let s: Scan;
			try {
				s = await prepareScan(file);
			} catch (e) {
				scanError =
					e instanceof Error && e.message === 'too-big'
						? t('archive.tooBig')
						: t('archive.readFailed');
				return;
			}
			// Kept even when reading fails: the original is worth keeping, the text can be typed.
			scan = s;
			onchange?.();
			const r = await readScan(gid, s);
			if (!r.text) {
				scanError = t('archive.readFailed');
				return;
			}
			if (!text.trim() || confirm(t('archive.replaceText'))) {
				text = r.text;
				if (r.title && !title.trim()) title = r.title;
				onchange?.();
			}
		} catch (e) {
			console.error(e);
			scanError =
				e instanceof FunctionsError && e.message === 'photo-limit'
					? t('archive.photoLimit')
					: t('archive.readFailed');
		} finally {
			reading = false;
		}
	}

	async function openOriginal() {
		// Open the window right away (pop-up blockers), then point it at the scan.
		const w = window.open('', '_blank');
		try {
			const url = scan
				? URL.createObjectURL(scan.blob)
				: original
					? await scanUrl(original.path)
					: null;
			if (url && w) w.location.href = url;
			else w?.close();
		} catch (e) {
			console.error(e);
			w?.close();
			scanError = t('archive.scanMissing');
		}
	}

	// --- rhyme helper ---
	let cursor = 0;
	let hintWord = $state('');
	let hintBusy = $state<HintKind | null>(null);
	let hint = $state<{ kind: HintKind; items: string[] } | null>(null);
	let hintsLeft = $state<number | null>(null);
	let hintError = $state('');
	let cursorWord = $state('');

	function trackCursor(e: Event) {
		cursor = (e.currentTarget as HTMLTextAreaElement).selectionStart ?? text.length;
		cursorWord = lastWordBefore(text, cursor);
	}
	// Opening the helper suggests the word before the cursor.
	$effect(() => {
		if (helping) untrack(() => (hintWord = lastWordBefore(text, cursor || text.length)));
	});

	async function getHint(kind: HintKind) {
		hintBusy = kind;
		hintError = '';
		try {
			const r = await askHint({
				groupId: gid,
				kind,
				word: hintWord,
				poem: text.slice(0, 4000),
				stanza: stanzaAt(text, cursor || text.length),
				gift,
				forWhom,
				lang
			});
			hint = { kind, items: r.suggestions };
			hintsLeft = r.remaining;
		} catch (e) {
			console.error(e);
			const code = e instanceof FunctionsError ? e.message : '';
			hintError =
				code === 'hint-limit'
					? t('hints.limit')
					: code === 'hints-unavailable'
						? t('hints.unavailable')
						: t('hints.failed');
		} finally {
			hintBusy = null;
		}
	}

	// --- full-screen writing (phone): the hints become a toolbar above the keyboard ---
	let fullscreen = $state(false);
	let viewport = $state('');
	$effect(() => {
		if (!fullscreen) return;
		const vv = window.visualViewport;
		// Follow the visible area, so the toolbar stays above the on-screen keyboard.
		const fit = () => (viewport = vv ? `top:${vv.offsetTop}px;height:${vv.height}px` : '');
		fit();
		vv?.addEventListener('resize', fit);
		vv?.addEventListener('scroll', fit);
		const overflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			vv?.removeEventListener('resize', fit);
			vv?.removeEventListener('scroll', fit);
			document.body.style.overflow = overflow;
		};
	});
	/** Keep the keyboard open: toolbar buttons must not take the focus from the text. */
	const keepFocus = (e: PointerEvent) => e.preventDefault();
	// --- smoother poem: a proposal, taken over only when the writers want it ---
	let beforeSmooth = $state<string | null>(null);
	const smoothLines = $derived.by(() => {
		if (hint?.kind !== 'smooth' || !hint.items[0]) return [];
		const old = text.split('\n');
		return hint.items[0].split('\n').map((line, i) => ({ line, changed: line !== old[i] }));
	});
	function applySmooth() {
		if (hint?.kind !== 'smooth' || !hint.items[0]) return;
		beforeSmooth = text;
		text = hint.items[0];
		hint = null;
		onchange?.();
	}
	function undoSmooth() {
		if (beforeSmooth === null) return;
		text = beforeSmooth;
		beforeSmooth = null;
		onchange?.();
	}

	function rhymeAtCursor() {
		hintWord = cursorWord;
		if (hintWord) void getHint('rhymes');
	}
</script>

{#snippet hintResults()}
	<div class="hint-results" aria-live="polite">
		{#if hintBusy}
			<p class="info small">{t('hints.thinking')}</p>
		{:else if hintError}
			<p class="error small">{hintError}</p>
		{:else if hint}
			{#if hint.kind === 'smooth' && hint.items.length === 0}
				<p class="info small">{t('hints.smoothNone')}</p>
			{:else if hint.items.length === 0}
				<p class="info small">{t('hints.none')}</p>
			{:else if hint.kind === 'smooth'}
				<p class="info small">{t('hints.smoothExplain')}</p>
				<div class="smooth-preview">
					{#each smoothLines as l, i (i)}
						<div class:changed={l.changed}>{l.line || '\u00a0'}</div>
					{/each}
				</div>
				<div>
					<button type="button" class="small-button" onclick={applySmooth}>
						{t('hints.apply')}
					</button>
				</div>
			{:else if hint.kind === 'rhymes'}
				<ul class="chips">
					{#each hint.items as item (item)}<li>{item}</li>{/each}
				</ul>
			{:else}
				<ul class="ideas">
					{#each hint.items as item (item)}<li>{item}</li>{/each}
				</ul>
			{/if}
		{/if}
		{#if beforeSmooth !== null && !hint}
			<p class="info small">
				{t('hints.smoothApplied')}
				<button type="button" class="link" onclick={undoSmooth}>{t('hints.undo')}</button>
			</p>
		{/if}
		{#if hintsLeft !== null}
			<p class="info small">{t('hints.left', { count: hintsLeft })}</p>
		{/if}
	</div>
{/snippet}

<div
	class="writer"
	class:fullscreen
	style={fullscreen ? viewport : undefined}
	role={fullscreen ? 'dialog' : undefined}
	aria-label={fullscreen ? t('poems.text') : undefined}
>
	{#if fullscreen}
		<div class="fs-top">
			<span class="fs-title">
				{heading || t('poems.text')}
				<span class="info small">{status}</span>
			</span>
			<IconButton
				icon="minimize"
				label={t('poems.exitFullscreen')}
				onclick={() => (fullscreen = false)}
			/>
		</div>
	{:else}
		<div class="text-label">
			<span>{t('poems.text')}</span>
			<span class="text-tools">
				<IconButton
					icon="camera"
					label={reading ? t('archive.reading') : t('archive.takePhoto')}
					disabled={reading}
					aria-busy={reading}
					onclick={() => cameraEl?.click()}
				/>
				<IconButton
					icon="file-upload"
					label={reading ? t('archive.reading') : t('archive.uploadFile')}
					disabled={reading}
					onclick={() => fileEl?.click()}
				/>
				<IconButton
					icon="maximize"
					label={t('poems.fullscreen')}
					onclick={() => (fullscreen = true)}
				/>
			</span>
			<!-- Camera straight away; and a file picker for a PDF or a photo taken earlier. -->
			<input
				class="file-input"
				type="file"
				accept="image/*"
				capture="environment"
				bind:this={cameraEl}
				onchange={fileChosen}
			/>
			<input
				class="file-input"
				type="file"
				accept="application/pdf,image/*"
				bind:this={fileEl}
				onchange={fileChosen}
			/>
		</div>
		{#if reading}<p class="info small">{t('archive.reading')}</p>{/if}
		{#if scanError}<p class="error small" role="alert">{scanError}</p>{/if}
		{#if scan || original}
			<p class="small original">
				<Icon name="file" size={16} />
				<span>{scan ? t('archive.scanReady') : t('archive.hasOriginal')}</span>
				<button type="button" class="link" onclick={openOriginal}>{t('archive.original')}</button>
			</p>
		{/if}
	{/if}
	<textarea
		rows="16"
		maxlength="20000"
		aria-label={t('poems.text')}
		placeholder={t('poems.textPlaceholder')}
		bind:value={text}
		oninput={(e) => {
			trackCursor(e);
			onchange?.();
		}}
		onclick={trackCursor}
		onkeyup={trackCursor}
		onkeydown={(e) => {
			if (e.key === 'Escape' && fullscreen) fullscreen = false;
		}}></textarea>
	{#if fullscreen}
		{#if hintBusy || hintError || hint}
			<div class="fs-results">
				{@render hintResults()}
				{#if !hintBusy}
					<IconButton
						icon="x"
						label={t('poems.closeReader')}
						onpointerdown={keepFocus}
						onclick={() => {
							hint = null;
							hintError = '';
						}}
					/>
				{/if}
			</div>
		{/if}
		<div class="fs-toolbar" role="toolbar" aria-label={t('hints.title')}>
			<Icon name="bulb" size={18} />
			<button
				type="button"
				class="secondary small-button"
				disabled={!cursorWord || hintBusy !== null}
				onpointerdown={keepFocus}
				onclick={rhymeAtCursor}
			>
				{cursorWord ? t('hints.rhymeOn', { word: cursorWord }) : t('hints.rhymes')}
			</button>
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null}
				onpointerdown={keepFocus}
				onclick={() => getHint('nudge')}
			>
				{t('hints.nudge')}
			</button>
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null}
				onpointerdown={keepFocus}
				onclick={() => getHint('start')}
			>
				{t('hints.start')}
			</button>
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null || !text.trim()}
				onpointerdown={keepFocus}
				onclick={() => getHint('smooth')}
			>
				{t('hints.smooth')}
			</button>
		</div>
	{/if}
</div>
{#if helping && !fullscreen}
	<div class="help" role="region" aria-label={t('hints.title')}>
		<strong class="help-title"><Icon name="bulb" size={18} /> {t('hints.title')}</strong>
		<p class="info small">{t('hints.explain')}</p>
		<div class="rhyme-row">
			<input
				aria-label={t('hints.rhymeWord')}
				placeholder={t('hints.rhymeWord')}
				maxlength="40"
				bind:value={hintWord}
			/>
			<button
				type="button"
				class="secondary small-button"
				disabled={!hintWord.trim() || hintBusy !== null}
				onclick={() => getHint('rhymes')}
			>
				{t('hints.rhymes')}
			</button>
		</div>
		<div class="hint-buttons">
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null}
				onclick={() => getHint('nudge')}
			>
				{t('hints.nudge')}
			</button>
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null}
				onclick={() => getHint('start')}
			>
				{t('hints.start')}
			</button>
			<button
				type="button"
				class="secondary small-button"
				disabled={hintBusy !== null || !text.trim()}
				onclick={() => getHint('smooth')}
			>
				{t('hints.smooth')}
			</button>
		</div>
		{@render hintResults()}
	</div>
{/if}

<style>
	.smooth-preview {
		font-family: Georgia, 'Times New Roman', serif;
		line-height: 1.5;
		white-space: pre-wrap;
		padding: 0.5rem 0.75rem;
		border-radius: 10px;
		background: var(--surface);
		border: 1px solid var(--border);
	}
	.smooth-preview .changed {
		background: color-mix(in srgb, var(--red) 12%, transparent);
		border-radius: 4px;
	}
	.text-tools {
		display: inline-flex;
		gap: 0.25rem;
	}
	.file-input {
		display: none;
	}
	.original {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}
	.link {
		background: none;
		border: none;
		padding: 0;
		color: var(--red);
		font: inherit;
		font-weight: 600;
		text-decoration: underline;
		cursor: pointer;
	}
	textarea {
		font: inherit;
		font-family: Georgia, 'Times New Roman', serif;
		font-size: 1.05rem;
		line-height: 1.5;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		resize: vertical;
		background: var(--bg);
		color: var(--text);
	}
	.writer {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.text-label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		color: var(--muted);
		font-size: 0.9rem;
	}
	.writer.fullscreen {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: var(--bg);
		padding: 0.5rem;
		box-sizing: border-box;
	}
	.fullscreen textarea {
		flex: 1;
		min-height: 0;
		resize: none;
		font-size: 1.15rem;
	}
	.fs-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.fs-title {
		display: flex;
		flex-direction: column;
		font-weight: 700;
		color: var(--red);
		min-width: 0;
	}
	.fs-results {
		display: flex;
		align-items: flex-start;
		gap: 0.25rem;
		max-height: 35%;
		overflow-y: auto;
		border: 1px dashed var(--border);
		border-radius: 10px;
		padding: 0.5rem;
	}
	.fs-results .hint-results {
		flex: 1;
	}
	.fs-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		color: var(--red);
		padding-bottom: env(safe-area-inset-bottom);
	}
	.fs-toolbar button {
		white-space: nowrap;
	}
	.hint-results {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.help {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.75rem;
		border: 1px dashed var(--border);
		border-radius: 10px;
		background: var(--bg);
	}
	.help-title {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		color: var(--red);
	}
	.rhyme-row,
	.hint-buttons {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.rhyme-row input {
		flex: 1;
		min-width: 8rem;
	}
	.small-button {
		padding: 0.45rem 0.9rem;
		font-size: 0.9rem;
	}
	.chips {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.chips li {
		background: var(--border);
		border-radius: 999px;
		padding: 0.15rem 0.65rem;
		font-family: Georgia, 'Times New Roman', serif;
	}
	.ideas {
		margin: 0;
		padding-left: 1.2rem;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
</style>
