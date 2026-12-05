<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import GroupName from '#lib/GroupName.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import { activeGroup } from '#lib/activeGroup.svelte.js';
	import {
		canArchive,
		deleteArchivePoem,
		newArchiveId,
		saveArchivePoem,
		watchArchivePoem
	} from '#lib/archive.js';
	import { deleteScan, uploadScan, type Scan } from '#lib/scans.js';
	import PoemWriter from '#lib/PoemWriter.svelte';
	import PoemReader from '#lib/PoemReader.svelte';
	import {
		watchEvent,
		watchEventGifts,
		watchGroup,
		watchHouseholds,
		watchMembers
	} from '#lib/groups.js';
	import { watchAllSecretGifts } from '#lib/gifts.js';
	import { LOCALE_NAMES, i18n, t } from '#lib/i18n/index.svelte.js';
	import { POEM_LANGUAGES, detectLanguage, type PoemLanguage } from '#lib/language.js';
	import type { ArchivePoem, Gift, Group, Household, Member, SintEvent } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	/**
	 * Type in (or correct) a poem of an earlier year: choose the group, the person and,
	 * once that group's pakjesavond is over, the gift they got. "Save and next" for many in a row.
	 */
	const gid = $derived(page.params.gid ?? '');
	const pid = $derived(page.params.pid ?? 'new');
	const isNew = $derived(pid === 'new');

	let group = $state<Group | null | undefined>(undefined);
	let members = $state<Member[]>([]);
	$effect(() => watchGroup(gid, (g) => (group = g)));
	$effect(() => watchMembers(gid, (m) => (members = m)));
	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	const allowed = $derived(canArchive(group, me));
	/** Other groups where I may add poems (to switch the group of a new poem). */
	const myGroups = $derived(activeGroup.memberships ?? []);

	let households = $state<Household[]>([]);
	$effect(() => watchHouseholds(gid, (h) => (households = h)));
	let sintEvent = $state<SintEvent | null>(null);
	$effect(() => {
		const eid = group?.currentEventId;
		sintEvent = null;
		if (!eid) return;
		return watchEvent(gid, eid, (e) => (sintEvent = e));
	});
	/** Pakjesavond of this group is over: archivists may see all its gifts (rules). */
	const passed = $derived(
		!!sintEvent?.celebrationAt && sintEvent.celebrationAt.getTime() < Date.now()
	);
	let gifts = $state<Gift[]>([]);
	let giftsLoaded = $state(false);
	let giftsError = $state(false);
	$effect(() => {
		const eid = group?.currentEventId;
		gifts = [];
		giftsLoaded = false;
		giftsError = false;
		if (!eid || !allowed || !passed) return;
		// Normal and secret gifts (for someone in the giver's own household) together.
		let normal: Gift[] = [];
		let secret: Gift[] = [];
		const set = () => {
			gifts = [...normal, ...secret].sort((a, b) => a.name.localeCompare(b.name));
			giftsLoaded = true;
		};
		const a = watchEventGifts(
			gid,
			eid,
			(g) => ((normal = g), set()),
			() => (giftsError = true)
		);
		const b = watchAllSecretGifts(
			gid,
			eid,
			(g) => ((secret = g), set()),
			() => (giftsError = true)
		);
		return () => {
			a();
			b();
		};
	});

	let forWhom = $state('');
	/**
	 * Who it was for: a household of the group (plus, optionally, who precisely: a child, one of a
	 * couple), or OTHER (a name typed in, for someone outside the group).
	 */
	const OTHER = '__other';
	let person = $state('');
	let precise = $state('');
	let memberId = $state<string | null>(null);
	let recipientHouseholdId = $state<string | null>(null);
	let giftId = $state<string | null>(null);
	let giftName = $state('');
	let from = $state('');
	let title = $state('');
	let text = $state('');
	let language = $state<PoemLanguage | null>(null);
	let existing = $state<ArchivePoem | null | undefined>(undefined);

	$effect(() => {
		if (isNew) {
			existing = null;
			return;
		}
		return watchArchivePoem(gid, pid, (p) => {
			// Fill the form once; later changes from others don't overwrite typing.
			if (existing === undefined && p) {
				forWhom = p.forWhom;
				memberId = p.memberId;
				const hid =
					p.recipientHouseholdId ?? members.find((m) => m.id === p.memberId)?.householdId ?? null;
				person = hid ?? OTHER;
				precise = hid && p.forWhom !== householdName(hid) ? p.forWhom : '';
				recipientHouseholdId = hid;
				giftId = p.giftId;
				giftName = p.giftName ?? '';
				from = p.from;
				title = p.title;
				text = p.text;
				language = p.language;
			}
			existing = p;
		});
	});
	const readOnly = $derived(!!existing?.sourceEventId);

	const householdChoices = $derived([...households].sort((a, b) => a.name.localeCompare(b.name)));
	/** Names to suggest for "wie precies": the household's members and names already on gifts. */
	const preciseNames = $derived(
		person && person !== OTHER
			? [
					...new Set([
						...members.filter((m) => m.householdId === person).map((m) => m.displayName),
						...gifts
							.filter((g) => g.recipientHouseholdId === person && g.forWhom)
							.map((g) => g.forWhom as string)
					])
				].sort()
			: []
	);
	function personChanged() {
		recipientHouseholdId = person && person !== OTHER ? person : null;
		precise = '';
		if (person === OTHER) {
			forWhom = '';
			memberId = null;
		}
		giftId = null;
		giftName = '';
	}
	// A household chosen: "for whom" is who precisely, else the household itself.
	$effect(() => {
		if (!person || person === OTHER) return;
		const name = precise.trim();
		forWhom = name || householdName(person);
		memberId =
			members.find(
				(m) => m.householdId === person && m.displayName.toLowerCase() === name.toLowerCase()
			)?.id ?? null;
	});
	/** Gifts the chosen person's household got (with "wie precies" first when it matches). */
	const giftsFor = $derived(
		recipientHouseholdId ? gifts.filter((g) => g.recipientHouseholdId === recipientHouseholdId) : []
	);
	/** The group's other gifts: in case a gift is filed under another household. */
	const otherGifts = $derived(gifts.filter((g) => !giftsFor.includes(g)));
	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '';
	const giftLabel = (g: Gift) => {
		const by = g.secret
			? (members.find((m) => m.id === g.givenBy)?.displayName ?? '')
			: householdName(g.buyerHouseholdId);
		return `${g.name}${g.forWhom ? ` (${g.forWhom})` : ''}${by ? ` · ${by}` : ''}`;
	};
	function giftChanged(value: string) {
		const g = gifts.find((x) => x.id === value);
		giftId = g?.id ?? null;
		giftName = g?.name ?? '';
		if (g?.forWhom && !precise.trim()) precise = g.forWhom;
	}
	const detected = $derived(detectLanguage(text));

	let busy = $state(false);
	let error = $state('');
	let saved = $state(false);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const uid = session.user?.uid;
		if (!uid || readOnly || !forWhom.trim() || !text.trim()) return;
		busy = true;
		error = '';
		saved = false;
		try {
			const id = isNew ? newArchiveId(gid) : pid;
			// The scan first (the poem points to it); without Storage the poem is still saved.
			let original: { path: string; contentType: Scan['contentType'] } | undefined;
			let scanFailed = false;
			if (scan) {
				try {
					original = await uploadScan(`groups/${gid}/archive/${id}`, scan);
				} catch (e) {
					console.error('Scan not stored', e);
					scanFailed = true;
				}
			}
			await saveArchivePoem(
				gid,
				id,
				uid,
				{
					forWhom,
					from,
					title,
					text,
					language,
					memberId,
					recipientHouseholdId,
					giftId,
					giftName
				},
				existing ? { addedBy: existing.addedBy } : undefined,
				original
			);
			if (original && existing?.original && existing.original.path !== original.path) {
				void deleteScan(existing.original.path);
			}
			scan = null;
			if (scanFailed) {
				error = t('archive.scanFailed');
				if (!isNew) return;
			}
			if (isNew) {
				// Next poem: same group, person and signature; the gift, poem and scan empty.
				giftId = null;
				giftName = '';
				title = '';
				text = '';
				language = null;
				saved = true;
				window.scrollTo({ top: 0, behavior: 'smooth' });
			} else {
				await goto(resolve('/archive'));
			}
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (isNew || readOnly || !confirm(t('archive.confirmDelete'))) return;
		try {
			if (existing) await deleteArchivePoem(gid, existing);
			await goto(resolve('/archive'));
		} catch (e) {
			console.error(e);
			error = t('wish.deleteFailed');
		}
	}

	// --- scan and rhyme helper (shared poem writer); the scan is stored on saving ---
	let helping = $state(false);
	let scan = $state<Scan | null>(null);
	let readingAloud = $state(false);
	const poemLanguage = $derived(language ?? detected ?? i18n.locale);
</script>

<svelte:head><title>{t('archive.title')} · eSint</title></svelte:head>

<PageHeader
	{gid}
	title={isNew ? t('archive.new') : t('archive.edit')}
	back={resolve('/archive')}
	backLabel={t('archive.title')}
>
	{#snippet actions()}
		{#if allowed && !readOnly}
			<IconButton
				icon="bulb"
				label={t('hints.open')}
				aria-expanded={helping}
				onclick={() => (helping = !helping)}
			/>
			<IconButton
				icon="book"
				label={t('poems.read')}
				disabled={!text.trim()}
				onclick={() => (readingAloud = true)}
			/>
		{/if}
		{#if !isNew && allowed && !readOnly}
			<IconButton icon="trash" label={t('poems.delete')} onclick={remove} />
		{/if}
	{/snippet}
</PageHeader>

{#if group === undefined || (group && !me)}
	<p class="info">{t('common.loading')}</p>
{:else if !allowed}
	<p class="card">{t('archive.notAllowed')}</p>
{:else if !isNew && existing === null}
	<p class="card">{t('poems.notFound')}</p>
{:else if readOnly}
	<p class="card info">{t('archive.fromThisYear')}</p>
{:else}
	<form class="card stack" onsubmit={save}>
		{#if saved}<p class="saved" role="status">{t('archive.saved')}</p>{/if}

		{#if isNew && myGroups.length > 1}
			<label>
				{t('archive.group')}
				<select
					value={gid}
					onchange={(e) =>
						goto(resolve('/archive/[gid]/[pid]', { gid: e.currentTarget.value, pid: 'new' }))}
				>
					{#each myGroups as m (m.groupId)}
						<option value={m.groupId}><GroupName gid={m.groupId} /></option>
					{/each}
				</select>
			</label>
		{/if}

		<label>
			{t('archive.person')}
			<select
				required
				value={person}
				onchange={(e) => {
					person = e.currentTarget.value;
					personChanged();
				}}
			>
				<option value="" disabled>{t('archive.chooseHousehold')}</option>
				{#each householdChoices as h (h.id)}
					<option value={h.id}>{h.name}</option>
				{/each}
				<option value={OTHER}>{t('archive.someoneElse')}</option>
			</select>
		</label>
		{#if person && person !== OTHER}
			<label>
				{t('poems.forWhomPrecise')}
				<input
					maxlength="60"
					list="archive-precise"
					placeholder={t('wish.forWhomPlaceholder')}
					bind:value={precise}
				/>
				<datalist id="archive-precise">
					{#each preciseNames as n (n)}<option value={n}></option>{/each}
				</datalist>
			</label>
		{/if}
		{#if person === OTHER}
			<label>
				{t('archive.forWhom')}
				<input required maxlength="60" bind:value={forWhom} />
			</label>
		{/if}

		{#if person && person !== OTHER}
			{#if passed && gifts.length > 0}
				<label>
					{t('archive.gift')}
					<select value={giftId ?? ''} onchange={(e) => giftChanged(e.currentTarget.value)}>
						<option value="">{t('archive.noGift')}</option>
						{#if giftsFor.length > 0}
							<optgroup label={t('gifts.for', { name: forWhom })}>
								{#each giftsFor as g (g.id)}
									<option value={g.id}>{giftLabel(g)}</option>
								{/each}
							</optgroup>
						{/if}
						{#if otherGifts.length > 0}
							<optgroup label={t('archive.otherGifts')}>
								{#each otherGifts as g (g.id)}
									<option value={g.id}>
										{giftLabel(g)} → {householdName(g.recipientHouseholdId)}
									</option>
								{/each}
							</optgroup>
						{/if}
					</select>
				</label>
				{#if giftsFor.length === 0}
					<p class="info small">{t('archive.noGiftsFor', { name: forWhom })}</p>
				{/if}
			{:else if !sintEvent?.celebrationAt}
				<p class="warn-box">
					{t('archive.needDate')}
					{#if me?.role === 'admin'}
						<a href={resolve('/groups/[gid]/manage', { gid })}>{t('manage.title')}</a>
					{/if}
				</p>
			{:else if !passed}
				<p class="warn-box">{t('archive.notPassedYet')}</p>
			{:else if giftsError}
				<p class="error small">{t('archive.giftsFailed')}</p>
			{:else if giftsLoaded}
				<p class="info small">{t('archive.noGiftsInGroup')}</p>
			{/if}
		{/if}
		{#if !giftId}
			<label>
				{t('archive.giftName')}
				<input maxlength="200" bind:value={giftName} />
			</label>
		{/if}

		<label>
			{t('archive.from')}
			<input maxlength="60" bind:value={from} />
			<span class="info small">{t('archive.fromHint')}</span>
		</label>
		<label>
			{t('poems.titleLabel')}
			<input maxlength="200" bind:value={title} />
		</label>
		<label>
			{t('poems.language')}
			<select
				value={language ?? ''}
				onchange={(e) => {
					const v = e.currentTarget.value;
					language = POEM_LANGUAGES.find((l) => l === v) ?? null;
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
			bind:text
			bind:title
			bind:helping
			bind:scan
			original={existing?.original ?? null}
			lang={poemLanguage}
			gift={giftName}
			{forWhom}
			heading={forWhom ? t('gifts.for', { name: forWhom }) : ''}
		/>

		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="buttons">
			<IconButton
				type="submit"
				variant="primary"
				icon="check"
				label={isNew ? t('archive.saveNext') : t('common.save')}
				disabled={busy}
				aria-busy={busy}
			/>
		</div>
	</form>
{/if}

{#if readingAloud}
	<PoemReader
		{title}
		{text}
		heading={forWhom ? t('gifts.for', { name: forWhom }) : ''}
		signature={from
			? `${t('poems.sint')} (${t('archive.writtenBy', { name: from })})`
			: t('poems.sint')}
		onclose={() => (readingAloud = false)}
	/>
{/if}

<style>
	.warn-box {
		margin: 0;
		padding: 0.6rem 0.75rem;
		border-radius: 10px;
		background: var(--border);
		font-size: 0.9rem;
		font-weight: 600;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
		font-weight: 400;
	}
	.saved {
		margin: 0;
		color: var(--red);
		font-weight: 600;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
