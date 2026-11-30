<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FunctionsError } from 'firebase/functions';
	import GroupName from '#lib/GroupName.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import { activeGroup } from '#lib/activeGroup.svelte.js';
	import {
		canArchive,
		deleteArchivePoem,
		deleteScan,
		newArchiveId,
		prepareScan,
		readScan,
		saveArchivePoem,
		scanUrl,
		uploadScan,
		type Scan,
		watchArchivePoem
	} from '#lib/archive.js';
	import {
		watchEvent,
		watchEventGifts,
		watchGroup,
		watchHouseholds,
		watchMembers
	} from '#lib/groups.js';
	import { LOCALE_NAMES, t } from '#lib/i18n/index.svelte.js';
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
	$effect(() => {
		const eid = group?.currentEventId;
		gifts = [];
		if (!eid || !allowed || !passed) return;
		return watchEventGifts(gid, eid, (g) => (gifts = g));
	});

	let forWhom = $state('');
	/** The person it was for: a member of the group, or OTHER (a name typed in). */
	const OTHER = '__other';
	let person = $state('');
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
				person = p.memberId ?? OTHER;
				recipientHouseholdId = p.recipientHouseholdId;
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

	const people = $derived(
		members.filter((m) => m.displayName).sort((a, b) => a.displayName.localeCompare(b.displayName))
	);
	function personChanged() {
		const m = members.find((x) => x.id === person);
		memberId = m?.id ?? null;
		recipientHouseholdId = m?.householdId ?? null;
		forWhom = m?.displayName ?? '';
		giftId = null;
		giftName = '';
	}
	/** Gifts the chosen person's household got (with "wie precies" first when it matches). */
	const giftsFor = $derived(
		recipientHouseholdId ? gifts.filter((g) => g.recipientHouseholdId === recipientHouseholdId) : []
	);
	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '';
	const giftLabel = (g: Gift) => {
		const by = householdName(g.buyerHouseholdId);
		return `${g.name}${g.forWhom ? ` (${g.forWhom})` : ''}${by ? ` · ${by}` : ''}`;
	};
	function giftChanged(value: string) {
		const g = giftsFor.find((x) => x.id === value);
		giftId = g?.id ?? null;
		giftName = g?.name ?? '';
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
					original = await uploadScan(gid, id, scan);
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
			photoError = '';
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

	// --- scan (photo or PDF) → text; the scan is stored with the poem on saving ---
	let reading = $state(false);
	let photoError = $state('');
	let scan = $state<Scan | null>(null);
	async function openOriginal() {
		// Open the window right away (pop-up blockers), then point it at the scan.
		const w = window.open('', '_blank');
		try {
			const url = scan
				? URL.createObjectURL(scan.blob)
				: existing?.original
					? await scanUrl(existing.original.path)
					: null;
			if (url && w) w.location.href = url;
			else w?.close();
		} catch (e) {
			console.error(e);
			w?.close();
			error = t('archive.scanMissing');
		}
	}
	async function photoChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		reading = true;
		photoError = '';
		saved = false;
		try {
			let s: Scan;
			try {
				s = await prepareScan(file);
			} catch (e) {
				photoError =
					e instanceof Error && e.message === 'too-big'
						? t('archive.tooBig')
						: t('archive.readFailed');
				return;
			}
			// Kept even when reading fails: the original is worth keeping, the text can be typed.
			scan = s;
			const r = await readScan(gid, s);
			if (!r.text) {
				photoError = t('archive.readFailed');
				return;
			}
			if (!text.trim() || confirm(t('archive.replaceText'))) {
				text = r.text;
				if (r.title && !title.trim()) title = r.title;
			}
		} catch (e) {
			console.error(e);
			photoError =
				e instanceof FunctionsError && e.message === 'photo-limit'
					? t('archive.photoLimit')
					: t('archive.readFailed');
		} finally {
			reading = false;
		}
	}
</script>

<svelte:head><title>{t('archive.title')} · eSint</title></svelte:head>

<PageHeader
	{gid}
	title={isNew ? t('archive.new') : t('archive.edit')}
	back={resolve('/archive')}
	backLabel={t('archive.title')}
>
	{#snippet actions()}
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
				<option value="" disabled>{t('archive.choosePerson')}</option>
				{#each people as m (m.id)}
					<option value={m.id}>{m.displayName}</option>
				{/each}
				<option value={OTHER}>{t('archive.someoneElse')}</option>
			</select>
		</label>
		{#if person === OTHER}
			<label>
				{t('archive.forWhom')}
				<input required maxlength="60" bind:value={forWhom} />
			</label>
		{/if}

		{#if person && person !== OTHER}
			{#if passed && giftsFor.length > 0}
				<label>
					{t('archive.gift')}
					<select value={giftId ?? ''} onchange={(e) => giftChanged(e.currentTarget.value)}>
						<option value="">{t('archive.noGift')}</option>
						{#each giftsFor as g (g.id)}
							<option value={g.id}>
								{giftLabel(g)}
							</option>
						{/each}
					</select>
				</label>
			{:else if !sintEvent?.celebrationAt}
				<p class="info small">{t('archive.needDate')}</p>
			{:else if !passed}
				<p class="info small">{t('archive.notPassedYet')}</p>
			{/if}
		{/if}
		{#if !giftId}
			<label>
				{t('archive.giftName')}
				<input maxlength="200" bind:value={giftName} />
			</label>
		{/if}

		<div class="photo">
			<label class="button secondary with-icon" aria-busy={reading}>
				<Icon name="camera" />
				{reading ? t('archive.reading') : t('archive.scan')}
				<input
					type="file"
					accept="image/*,application/pdf"
					disabled={reading}
					onchange={photoChosen}
				/>
			</label>
			<p class="info small">{t('archive.scanHint')}</p>
			{#if scan || existing?.original}
				<p class="small original">
					<Icon name="file" size={16} />
					<span>{scan ? t('archive.scanReady') : t('archive.hasOriginal')}</span>
					<button type="button" class="link" onclick={openOriginal}>{t('archive.original')}</button>
				</p>
			{/if}
			{#if photoError}<p class="error small" role="alert">{photoError}</p>{/if}
		</div>

		<label>
			{t('archive.from')}
			<input maxlength="60" placeholder={t('archive.fromPlaceholder')} bind:value={from} />
			<span class="info small">{t('archive.fromHint')}</span>
		</label>
		<label>
			{t('poems.titleLabel')}
			<input maxlength="200" bind:value={title} />
		</label>
		<label>
			{t('poems.text')}
			<textarea required rows="14" maxlength="20000" class="poem-text" bind:value={text}></textarea>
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

		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="buttons">
			<IconButton
				type="submit"
				variant="primary"
				icon="check"
				label={isNew ? t('archive.saveNext') : t('common.save')}
				disabled={busy || reading}
				aria-busy={busy}
			/>
		</div>
	</form>
{/if}

<style>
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
	.photo {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.photo label {
		align-self: flex-start;
		flex-direction: row;
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		cursor: pointer;
	}
	.photo input {
		display: none;
	}
	.poem-text {
		font-family: Georgia, 'Times New Roman', serif;
		font-size: 1.05rem;
		line-height: 1.5;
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
