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
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import { watchSecretGifts } from '#lib/gifts.js';
	import type { Gift, Group, Household, Member, Poem } from '#lib/model.js';
	import {
		createPoem,
		deletePoem,
		poemScanFolder,
		savePoem,
		setPoemOriginal,
		watchOurPoems,
		watchPoem,
		watchSecretPoems,
		type PoemFields
	} from '#lib/poems.js';
	import PoemWriter from '#lib/PoemWriter.svelte';
	import { printPoem } from '#lib/print.svelte.js';
	import { deleteScan, uploadScan, type Scan } from '#lib/scans.js';
	import { session } from '#lib/session.svelte.js';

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
	// Gifts that already have a poem (another one than this) are left out of the list.
	let otherPoems = $state<Poem[]>([]);
	$effect(() => {
		if (!me || !eventId) return;
		const uid = session.user?.uid;
		if (secret) {
			if (!uid) return;
			return watchSecretPoems(gid, eventId, uid, (p) => (otherPoems = p));
		}
		return watchOurPoems(gid, eventId, me.householdId, (p) => (otherPoems = p));
	});
	const takenGiftIds = $derived(
		new Set(otherPoems.filter((p) => p.id !== pid && p.giftId).map((p) => p.giftId))
	);
	const giftOptions = $derived(
		gifts
			.filter((g) => g.id === fields.giftId || !takenGiftIds.has(g.id))
			.sort(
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
			if (scan) await storeScan();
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
		if (remote?.original) void deleteScan(remote.original.path);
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

	// --- scan of a poem written on paper: stored with the poem (private, like the poem) ---
	let helping = $state(false);
	let scan = $state<Scan | null>(null);
	async function storeScan() {
		if (!scan || !me || !eventId || pid === 'new') return;
		const pending = scan;
		try {
			const original = await uploadScan(poemScanFolder(gid, eventId, pid, store), pending);
			if (remote?.original && remote.original.path !== original.path)
				void deleteScan(remote.original.path);
			await setPoemOriginal(gid, eventId, pid, me.id, original, store);
			if (scan === pending) scan = null;
		} catch (e) {
			console.error('Scan not stored', e);
			error = t('archive.scanFailed');
		}
	}
</script>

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
				onclick={() => (helping = !helping)}
			/>
			<IconButton
				icon="book"
				label={t('poems.read')}
				disabled={!fields.text.trim()}
				onclick={() => (reading = true)}
			/>
			<IconButton
				icon="printer"
				label={t('poems.print')}
				disabled={!fields.text.trim()}
				onclick={() =>
					printPoem({
						title: fields.title,
						text: fields.text,
						heading: recipientName ? t('gifts.for', { name: recipientName }) : '',
						signature: t('poems.sint')
					})}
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
		{:else if giftOptions.length === 0}
			<p class="info small">{t('poems.allGiftsHavePoem')}</p>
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
		<PoemWriter
			{gid}
			bind:text={fields.text}
			bind:title={fields.title}
			bind:helping
			bind:scan
			original={remote?.original ?? null}
			lang={poemLanguage}
			gift={gifts.find((g) => g.id === fields.giftId)?.name ?? ''}
			forWhom={fields.forWhom.trim() || recipientName}
			heading={recipientName ? t('gifts.for', { name: recipientName }) : ''}
			status={saveStatus}
			onchange={changed}
		/>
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
