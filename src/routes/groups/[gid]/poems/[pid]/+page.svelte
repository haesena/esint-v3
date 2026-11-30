<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PoemReader from '#lib/PoemReader.svelte';
	import { LOCALE_NAMES, formatDate, i18n, t } from '#lib/i18n/index.svelte.js';
	import { POEM_LANGUAGES, detectLanguage } from '#lib/language.js';
	import { FunctionsError } from 'firebase/functions';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import { watchSecretGifts } from '#lib/gifts.js';
	import type { Gift, Group, Household, Member, Poem } from '#lib/model.js';
	import {
		askHint,
		createPoem,
		deletePoem,
		lastWordBefore,
		savePoem,
		stanzaAt,
		watchPoem,
		type HintKind,
		type PoemFields
	} from '#lib/poems.js';
	import { session } from '#lib/session.svelte.js';
	import { transcribePoem } from '#lib/archive.js';

	const gid = $derived(page.params.gid ?? '');
	let pid = $state(page.params.pid ?? 'new');
	/** Secret poem (for a secret gift to someone in our own household): only for me. */
	const secret = page.url.searchParams.get('secret') === '1';
	const store = secret ? 'secretPoems' : 'poems';
	let group = $state<Group | null>(null);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);

	$effect(() => watchGroup(gid, (g) => (group = g)));
	$effect(() => watchMembers(gid, (m) => (members = m)));
	$effect(() => watchHouseholds(gid, (h) => (households = h)));

	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	const eventId = $derived(group?.currentEventId ?? null);
	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';

	// --- the poem, edited by both partners: last write wins, remote changes apply when idle ---
	let fields = $state<PoemFields>({
		recipientHouseholdId: '',
		giftId: null,
		forWhom: '',
		title: '',
		text: '',
		status: 'draft',
		revealAuthor: false,
		language: null
	});
	let remote = $state<Poem | null>(null);
	let notFound = $state(false);
	let dirty = false;
	let saving = $state(false);
	let saved = $state(false);
	let error = $state('');

	// The poem goes with one of our gifts (Onze cadeaus).
	let gifts = $state<Gift[]>([]);
	$effect(() => {
		if (!me || !eventId) return;
		const uid = session.user?.uid;
		if (secret) {
			if (!uid) return;
			return watchSecretGifts(gid, eventId, uid, (g) => (gifts = g));
		}
		return watchOurGifts(gid, eventId, me.householdId, (g) => (gifts = g));
	});
	const giftOptions = $derived(
		[...gifts].sort(
			(a, b) =>
				householdName(a.recipientHouseholdId).localeCompare(
					householdName(b.recipientHouseholdId)
				) || a.name.localeCompare(b.name)
		)
	);
	const giftLabel = (g: Gift) =>
		`${g.name} – ${t('gifts.for', { name: g.forWhom || householdName(g.recipientHouseholdId) })}`;
	/** Poem without a gift (from before) or whose gift is gone: ask to pick one. */
	const needsGift = $derived(
		pid !== 'new' && !!remote && (!fields.giftId || !gifts.some((g) => g.id === fields.giftId))
	);

	function applyGift(g: Gift) {
		fields.giftId = g.id;
		fields.recipientHouseholdId = g.recipientHouseholdId;
		if (!fields.forWhom.trim() && g.forWhom) fields.forWhom = g.forWhom;
	}

	function chooseGift(event: Event) {
		const g = gifts.find((x) => x.id === (event.currentTarget as HTMLSelectElement).value);
		if (!g) return;
		applyGift(g);
		changed();
	}

	// Coming from a gift in Onze cadeaus (?gift=…): the new poem starts with that gift chosen.
	// Not saved yet: that happens once you start writing.
	let presetDone = false;
	$effect(() => {
		const wanted = page.url.searchParams.get('gift');
		if (presetDone || pid !== 'new' || !wanted) return;
		const g = gifts.find((x) => x.id === wanted);
		if (!g) return;
		presetDone = true;
		applyGift(g);
	});

	$effect(() => {
		if (!eventId || pid === 'new') return;
		return watchPoem(
			gid,
			eventId,
			pid,
			(p) => {
				if (!p) {
					notFound = true;
					return;
				}
				remote = p;
				if (!dirty && !saving) {
					fields = {
						recipientHouseholdId: p.recipientHouseholdId,
						giftId: p.giftId,
						forWhom: p.forWhom ?? '',
						title: p.title,
						text: p.text,
						status: p.status,
						revealAuthor: p.revealAuthor,
						language: p.language
					};
				}
			},
			() => (notFound = true),
			store
		);
	});

	let timer: ReturnType<typeof setTimeout> | undefined;
	function changed() {
		dirty = true;
		saved = false;
		clearTimeout(timer);
		timer = setTimeout(saveSoon, 1200);
	}
	onDestroy(() => {
		clearTimeout(timer);
		if (dirty) void save();
	});
	const saveSoon = () => void save();

	async function save() {
		if (!me || !eventId || !fields.recipientHouseholdId || saving) return;
		saving = true;
		error = '';
		dirty = false;
		try {
			if (pid === 'new') {
				pid = await createPoem(
					gid,
					eventId,
					me.householdId,
					me.id,
					$state.snapshot(fields),
					secret ? session.user?.uid : undefined
				);
				// Only the URL changes; the editor keeps its state and focus.
				const url = resolve('/groups/[gid]/poems/[pid]', { gid, pid });
				// Resolved route plus ?secret=1 for secret poems.
				// eslint-disable-next-line svelte/no-navigation-without-resolve
				await goto(secret ? `${url}?secret=1` : url, { shallow: true, replace: true });
			} else {
				await savePoem(gid, eventId, pid, me.id, $state.snapshot(fields), store);
			}
			saved = true;
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
			dirty = true;
		} finally {
			saving = false;
		}
		if (dirty) changed();
	}

	async function remove() {
		if (!eventId || !confirm(t('poems.confirmDelete'))) return;
		clearTimeout(timer);
		dirty = false;
		if (pid !== 'new') await deletePoem(gid, eventId, pid, store);
		await goto(resolve('/groups/[gid]/poems', { gid }));
	}

	const memberName = (mid: string) => members.find((m) => m.id === mid)?.displayName ?? '';
	const recipientName = $derived(
		fields.forWhom.trim() ||
			households.find((h) => h.id === fields.recipientHouseholdId)?.name ||
			''
	);
	const lastEdit = $derived(
		remote?.updatedAt
			? t('poems.lastEdited', {
					name: memberName(remote.updatedBy),
					date: formatDate(remote.updatedAt, { hour: '2-digit', minute: '2-digit' })
				})
			: ''
	);
	const saveStatus = $derived(
		!fields.recipientHouseholdId
			? t('poems.chooseGiftFirst')
			: saving
				? t('common.saving')
				: error
					? error
					: saved
						? t('common.saved')
						: lastEdit
	);
	// Language of the poem: chosen, else recognised from the text, else the app language.
	const detected = $derived(detectLanguage(fields.text));
	const poemLanguage = $derived(fields.language ?? detected ?? i18n.locale);

	let reading = $state(false);

	// --- rhyme helper: clues when you're stuck, never whole lines ---
	let helping = $state(false);
	let cursor = 0;
	let hintWord = $state('');
	let hintBusy = $state<HintKind | null>(null);
	let hint = $state<{ kind: HintKind; items: string[] } | null>(null);
	let hintsLeft = $state<number | null>(null);
	let hintError = $state('');

	let cursorWord = $state('');
	function trackCursor(e: Event) {
		cursor = (e.currentTarget as HTMLTextAreaElement).selectionStart ?? fields.text.length;
		cursorWord = lastWordBefore(fields.text, cursor);
	}

	// --- full-screen writing (phone): the hints become a toolbar above the keyboard ---
	// --- photo → text (e.g. a poem written on paper first) ---
	let photoEl = $state<HTMLInputElement>();
	let readingPhoto = $state(false);
	let photoError = $state('');
	async function photoChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		readingPhoto = true;
		photoError = '';
		try {
			const r = await transcribePoem(gid, file);
			if (!r.text) {
				photoError = t('archive.readFailed');
				return;
			}
			if (!fields.text.trim() || confirm(t('archive.replaceText'))) {
				fields.text = r.text;
				if (r.title && !fields.title.trim()) fields.title = r.title;
				changed();
			}
		} catch (e) {
			console.error(e);
			photoError =
				e instanceof FunctionsError && e.message === 'photo-limit'
					? t('archive.photoLimit')
					: t('archive.readFailed');
		} finally {
			readingPhoto = false;
		}
	}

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
	function rhymeAtCursor() {
		hintWord = cursorWord;
		if (hintWord) void getHint('rhymes');
	}

	function toggleHelp() {
		helping = !helping;
		if (helping) hintWord = lastWordBefore(fields.text, cursor || fields.text.length);
	}

	async function getHint(kind: HintKind) {
		hintBusy = kind;
		hintError = '';
		try {
			const r = await askHint({
				groupId: gid,
				kind,
				word: hintWord,
				poem: fields.text.slice(0, 4000),
				stanza: stanzaAt(fields.text, cursor || fields.text.length),
				gift: gifts.find((g) => g.id === fields.giftId)?.name ?? '',
				forWhom: fields.forWhom.trim() || recipientName,
				lang: poemLanguage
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
</script>

{#snippet hintResults()}
	<div class="hint-results" aria-live="polite">
		{#if hintBusy}
			<p class="info small">{t('hints.thinking')}</p>
		{:else if hintError}
			<p class="error small">{hintError}</p>
		{:else if hint}
			{#if hint.items.length === 0}
				<p class="info small">{t('hints.none')}</p>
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
		{#if hintsLeft !== null}
			<p class="info small">{t('hints.left', { count: hintsLeft })}</p>
		{/if}
	</div>
{/snippet}

<svelte:head><title>{fields.title || t('poems.title')} · eSint</title></svelte:head>

{#if notFound}
	<p class="card">{t('poems.notFound')}</p>
{:else}
	<PageHeader
		{gid}
		title={pid === 'new' ? t('poems.new') : t('poems.edit')}
		back={resolve('/groups/[gid]/poems', { gid })}
		backLabel={t('poems.title')}
	>
		{#snippet actions()}
			<IconButton
				icon="bulb"
				label={t('hints.open')}
				aria-expanded={helping}
				onclick={toggleHelp}
			/>
			<IconButton
				icon="book"
				label={t('poems.read')}
				disabled={!fields.text.trim()}
				onclick={() => (reading = true)}
			/>
			<IconButton icon="trash" label={t('poems.delete')} onclick={remove} />
		{/snippet}
	</PageHeader>

	{#if secret}
		<p class="secret-note"><Icon name="eye-off" size={16} /> {t('poems.secretNote')}</p>
	{/if}
	<form class="card stack" onsubmit={(e) => e.preventDefault()}>
		{#if needsGift}
			<p class="warn-box" role="alert">
				{t('poems.chooseGiftOld', { name: householdName(fields.recipientHouseholdId) })}
			</p>
		{/if}
		{#if gifts.length === 0}
			<p class="info small">
				{t('poems.noGifts')}
				<a href={resolve('/groups/[gid]/gifts', { gid })}>{t('group.archiveGifts')}</a>
			</p>
		{:else}
			<label>
				{t('poems.gift')}
				<select required value={fields.giftId ?? ''} onchange={chooseGift}>
					<option value="" disabled>{t('poems.chooseGift')}</option>
					{#each giftOptions as g (g.id)}
						<option value={g.id}>{giftLabel(g)}</option>
					{/each}
				</select>
			</label>
		{/if}
		<label>
			{t('gift.forWhom')}
			<input
				maxlength="60"
				placeholder={t('wish.forWhomPlaceholder')}
				bind:value={fields.forWhom}
				oninput={changed}
			/>
		</label>
		<label>
			{t('poems.titleLabel')}
			<input maxlength="100" bind:value={fields.title} oninput={changed} />
		</label>
		<label>
			{t('poems.language')}
			<select
				value={fields.language ?? ''}
				onchange={(e) => {
					const v = e.currentTarget.value;
					fields.language = POEM_LANGUAGES.find((l) => l === v) ?? null;
					changed();
				}}
			>
				<option value="">
					{detected
						? t('poems.languageAutoDetected', { language: LOCALE_NAMES[detected] })
						: t('poems.languageAuto')}
				</option>
				{#each POEM_LANGUAGES as l (l)}
					<option value={l}>{LOCALE_NAMES[l]}</option>
				{/each}
			</select>
		</label>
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
						{recipientName ? t('gifts.for', { name: recipientName }) : t('poems.text')}
						<span class="info small">{saveStatus}</span>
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
							label={readingPhoto ? t('archive.reading') : t('archive.photo')}
							disabled={readingPhoto}
							aria-busy={readingPhoto}
							onclick={() => photoEl?.click()}
						/>
						<IconButton
							icon="maximize"
							label={t('poems.fullscreen')}
							onclick={() => (fullscreen = true)}
						/>
					</span>
					<input
						class="photo-input"
						type="file"
						accept="image/*"
						capture="environment"
						bind:this={photoEl}
						onchange={photoChosen}
					/>
				</div>
				{#if readingPhoto}<p class="info small">{t('archive.reading')}</p>{/if}
				{#if photoError}<p class="error small" role="alert">{photoError}</p>{/if}
			{/if}
			<textarea
				rows="16"
				maxlength="20000"
				aria-label={t('poems.text')}
				placeholder={t('poems.textPlaceholder')}
				bind:value={fields.text}
				oninput={(e) => {
					trackCursor(e);
					changed();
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
				</div>
				{@render hintResults()}
			</div>
		{/if}
		<label class="check">
			<input
				type="checkbox"
				checked={fields.status === 'ready'}
				onchange={(e) => {
					fields.status = e.currentTarget.checked ? 'ready' : 'draft';
					changed();
				}}
			/>
			{t('poems.markReady')}
		</label>
		<label class="check">
			<input type="checkbox" bind:checked={fields.revealAuthor} onchange={changed} />
			{t('poems.revealAuthor')}
		</label>
		<p class="info small" role="status">
			{#if error}<span class="error">{error}</span>{:else}{saveStatus}{/if}
		</p>
	</form>
{/if}

{#if reading}
	<PoemReader
		title={fields.title}
		text={fields.text}
		heading={recipientName ? t('gifts.for', { name: recipientName }) : ''}
		signature={t('poems.sint')}
		onclose={() => (reading = false)}
	/>
{/if}

<style>
	.text-tools {
		display: inline-flex;
		gap: 0.25rem;
	}
	.photo-input {
		display: none;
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
	.secret-note {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0 0 0.75rem;
		font-weight: 600;
		color: var(--muted);
	}
	.warn-box {
		margin: 0;
		padding: 0.6rem 0.75rem;
		border-radius: 10px;
		background: var(--border);
		font-size: 0.9rem;
		font-weight: 600;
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
	.check {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.6rem;
	}
	.check input {
		width: 1.2rem;
		height: 1.2rem;
		accent-color: var(--red);
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
</style>
