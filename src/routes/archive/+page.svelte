<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import PoemReader from '#lib/PoemReader.svelte';
	import { activeGroup } from '#lib/activeGroup.svelte.js';
	import { canArchive, watchArchive } from '#lib/archive.js';
	import { scanUrl } from '#lib/scans.js';
	import {
		watchEvent,
		watchEventGifts,
		watchGroup,
		watchHouseholds,
		watchMembers
	} from '#lib/groups.js';
	import { watchAllSecretGifts } from '#lib/gifts.js';
	import { t } from '#lib/i18n/index.svelte.js';
	import type { ArchivePoem, Gift, Group, Household, Member, SintEvent } from '#lib/model.js';

	/**
	 * The archive of one group at a time (chosen at the top): a card per household with, per person,
	 * the gifts they got (once an admin revealed them) with their poems, and the poems without a
	 * revealed gift (e.g. typed in from earlier years).
	 */
	const memberships = $derived(activeGroup.memberships ?? []);
	let groups = $state<Record<string, Group | null>>({});
	let events = $state<Record<string, SintEvent | null>>({});
	let error = $state('');

	$effect(() => {
		const stops = memberships.map((m) => watchGroup(m.groupId, (g) => (groups[m.groupId] = g)));
		return () => stops.forEach((stop) => stop());
	});
	/** Group id → event id, as a stable key for the event subscriptions. */
	const eventKeys = $derived(
		Object.entries(groups)
			.filter(([, g]) => g?.currentEventId)
			.map(([gid, g]) => `${gid}/${g?.currentEventId}`)
			.join(',')
	);
	$effect(() => {
		const keys = eventKeys ? eventKeys.split(',') : [];
		const stops = keys.map((key) => {
			const [gid, eid] = key.split('/');
			return watchEvent(gid, eid, (e) => (events[gid] = e));
		});
		return () => stops.forEach((stop) => stop());
	});
	const dateOf = (gid: string) => events[gid]?.celebrationAt?.getTime() ?? 0;
	const groupName = (gid: string) => groups[gid]?.name ?? '…';
	/** My groups, newest pakjesavond first. */
	const groupIds = $derived(
		memberships
			.map((m) => m.groupId)
			.sort((a, b) => dateOf(b) - dateOf(a) || groupName(a).localeCompare(groupName(b)))
	);

	// --- the chosen group (remembered on this device; the active group to start with) ---
	const KEY = 'esint.archiveGroup';
	let chosen = $state('');
	try {
		chosen = localStorage.getItem(KEY) ?? '';
	} catch {
		// No storage: start with the active group.
	}
	const gid = $derived(
		groupIds.includes(chosen) ? chosen : (activeGroup.groupId ?? groupIds[0] ?? '')
	);
	function choose(value: string) {
		chosen = value;
		try {
			localStorage.setItem(KEY, value);
		} catch {
			// Not remembered: fine.
		}
	}

	// --- that group's poems, people, and (once revealed) gifts ---
	let poems = $state<ArchivePoem[] | null>(null);
	let households = $state<Household[]>([]);
	let members = $state<Member[]>([]);
	let gifts = $state<Gift[]>([]);
	$effect(() => {
		const g = gid;
		poems = null;
		households = [];
		members = [];
		if (!g) return;
		const stops = [
			watchArchive(
				g,
				(p) => (poems = p),
				(e) => {
					console.error(e);
					error = t('poems.loadFailed');
				}
			),
			watchHouseholds(g, (h) => (households = h)),
			watchMembers(g, (m) => (members = m))
		];
		return () => stops.forEach((stop) => stop());
	});
	const revealedEvent = $derived(
		gid && events[gid]?.giftsRevealed ? (groups[gid]?.currentEventId ?? '') : ''
	);
	$effect(() => {
		const g = gid;
		const eid = revealedEvent;
		gifts = [];
		if (!g || !eid) return;
		return untrack(() => {
			let normal: Gift[] = [];
			let secret: Gift[] = [];
			const set = () => (gifts = [...normal, ...secret]);
			const a = watchEventGifts(g, eid, (x) => ((normal = x), set()));
			const b = watchAllSecretGifts(g, eid, (x) => ((secret = x), set()));
			return () => {
				a();
				b();
			};
		});
	});

	/** Names as people know them: "sophie@…" (an account without a name) becomes "sophie". */
	const clean = (name: string | null | undefined) =>
		(name ?? '').replace(/([^\s@&,]+)@[^\s&,]+/g, '$1').trim();
	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '';
	const giverOf = (g: Gift) =>
		g.secret
			? (members.find((m) => m.id === g.givenBy)?.displayName ?? '')
			: householdName(g.buyerHouseholdId);
	const lc = (s: string) => s.trim().toLowerCase();
	/** The household a poem belongs to: stored, or through the person it was for. */
	function householdOf(p: ArchivePoem): string {
		if (p.recipientHouseholdId) return p.recipientHouseholdId;
		const member =
			members.find((m) => m.id === p.memberId) ??
			members.find((m) => lc(m.displayName) === lc(p.forWhom));
		if (member) return member.householdId;
		return households.find((h) => lc(h.name) === lc(p.forWhom))?.id ?? '';
	}
	/** The person within the household ('' = the whole household). */
	const personOf = (name: string | null | undefined, hid: string) =>
		!name?.trim() || name.trim() === '?' || lc(name) === lc(householdName(hid)) ? '' : name.trim();

	/** The person a poem was for ("wie precies"); '' = the whole household. */
	const poemPerson = (p: ArchivePoem, hid: string) => personOf(p.forWhom, hid);

	let search = $state('');
	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	const matches = (...fields: (string | null | undefined)[]) => {
		const q = norm(search.trim());
		return !q || fields.some((f) => norm(f ?? '').includes(q));
	};

	interface Entry {
		gift: Gift | null;
		from: string;
		poems: ArchivePoem[];
	}
	/** A card per household; inside per person: gifts (with their poems), then other poems. */
	const cards = $derived.by(() => {
		const all = poems ?? [];
		const giftIds = new Set(gifts.map((g) => g.id));
		const byHousehold: Record<string, Record<string, Entry[]>> = {};
		const add = (hid: string, person: string, entry: Entry) => {
			const people = (byHousehold[hid] ??= {});
			(people[person] ??= []).push(entry);
		};
		for (const g of gifts) {
			const linked = all.filter((p) => p.giftId === g.id);
			const from = giverOf(g);
			const text = linked.flatMap((p) => [p.title, p.text, p.from]);
			if (!matches(g.name, g.forWhom, from, householdName(g.recipientHouseholdId), ...text))
				continue;
			// The gift's person, or else the person its poem was written for (e.g. a wish of the
			// household, with a poem for one of them).
			const hid = g.recipientHouseholdId;
			const person =
				personOf(g.forWhom, hid) || linked.map((p) => poemPerson(p, hid)).find(Boolean) || '';
			add(hid, person, {
				gift: g,
				from,
				poems: linked
			});
		}
		for (const p of all) {
			if (p.giftId && giftIds.has(p.giftId)) continue;
			const hid = householdOf(p);
			if (!matches(p.title, p.text, p.forWhom, p.from, p.giftName, householdName(hid))) continue;
			add(hid, poemPerson(p, hid), { gift: null, from: '', poems: [p] });
		}
		return Object.entries(byHousehold)
			.map(([hid, people]) => ({
				hid,
				name: householdName(hid) || t('archive.others'),
				people: Object.entries(people)
					.sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
					.map(([person, entries]) => ({
						person,
						entries: entries.sort(
							(a, b) =>
								Number(!a.gift) - Number(!b.gift) ||
								(a.gift?.name ?? a.poems[0]?.title ?? '').localeCompare(
									b.gift?.name ?? b.poems[0]?.title ?? ''
								)
						)
					}))
			}))
			.sort((a, b) => (a.hid === '' ? 1 : b.hid === '' ? -1 : a.name.localeCompare(b.name)));
	});
	const poemCount = $derived(poems?.length ?? 0);

	interface Row {
		key: string;
		name: string;
		meta: string;
		poem: ArchivePoem | null;
	}
	/** One line per gift (or per poem of a gift), and one per poem without a gift. */
	function rows(entries: Entry[]): Row[] {
		return entries.flatMap((e): Row[] => {
			const giver = clean(e.from);
			if (e.gift) {
				const gift = e.gift;
				const from = giver ? t('gifts.from', { name: giver }) : '';
				if (e.poems.length === 0)
					return [{ key: gift.id, name: gift.name, meta: from, poem: null }];
				return e.poems.map((p) => {
					const writer = clean(p.from);
					const by = writer && writer !== giver ? t('archive.poemBy', { name: writer }) : '';
					return {
						key: p.id,
						name: gift.name,
						meta: [from, by, p.title ? `“${p.title}”` : ''].filter(Boolean).join(' · '),
						poem: p
					};
				});
			}
			return e.poems.map((p) => {
				const writer = clean(p.from);
				const by = writer ? t('archive.writtenBy', { name: writer }) : '';
				const name = p.giftName || p.title || t('archive.poem');
				const title = p.giftName && p.title ? `“${p.title}”` : '';
				return { key: p.id, name, meta: [by, title].filter(Boolean).join(' · '), poem: p };
			});
		});
	}
	function counts(card: { people: { entries: Entry[] }[] }) {
		const entries = card.people.flatMap((x) => x.entries);
		const g = entries.filter((e) => e.gift).length;
		const n = entries.reduce((sum, e) => sum + e.poems.length, 0);
		return [
			g ? t(g === 1 ? 'archive.oneGift' : 'archive.gifts', { count: g }) : '',
			n ? t(n === 1 ? 'archive.onePoem' : 'archive.poemCount', { count: n }) : ''
		]
			.filter(Boolean)
			.join(' · ');
	}

	/** Groups where I may type in poems; the chosen group first. */
	const writable = $derived(
		memberships
			.filter((m) => canArchive(groups[m.groupId], m))
			.sort((a, b) => Number(b.groupId === gid) - Number(a.groupId === gid))
	);
	const mayEdit = (p: ArchivePoem) =>
		!p.sourceEventId &&
		canArchive(
			groups[p.groupId],
			memberships.find((m) => m.groupId === p.groupId)
		);
	/** Signed "Sint" when read aloud; in the archive the writers are shown too. */
	const signature = (p: ArchivePoem) =>
		p.from ? `${t('poems.sint')} (${t('archive.writtenBy', { name: p.from })})` : t('poems.sint');

	let reading = $state<ArchivePoem | null>(null);

	/** The scan of the printed poem: open the window first (pop-up blockers), then load it. */
	async function openOriginal(p: ArchivePoem) {
		if (!p.original) return;
		const w = window.open('', '_blank');
		try {
			const url = await scanUrl(p.original.path);
			if (w) w.location.href = url;
		} catch (e) {
			console.error(e);
			w?.close();
			error = t('archive.scanMissing');
		}
	}
</script>

<svelte:head><title>{t('archive.title')} · eSint</title></svelte:head>

<PageHeader eyebrow="eSint" title={t('archive.title')} subtitle={t('archive.explain')}>
	{#snippet actions()}
		{#if writable.length > 0}
			<IconButton
				icon="plus"
				variant="primary"
				label={t('archive.add')}
				onclick={() =>
					goto(resolve('/archive/[gid]/[pid]', { gid: writable[0].groupId, pid: 'new' }))}
			/>
		{/if}
	{/snippet}
</PageHeader>

{#if error}<p class="error">{error}</p>{/if}

{#if groupIds.length > 1}
	<label class="group-choice">
		<span class="label">{t('archive.group')}</span>
		<select value={gid} onchange={(e) => choose(e.currentTarget.value)}>
			{#each groupIds as id (id)}
				<option value={id}>{groupName(id)}</option>
			{/each}
		</select>
	</label>
{/if}

<label class="search">
	<Icon name="search" size={18} />
	<input type="search" placeholder={t('archive.search')} bind:value={search} />
</label>

{#if activeGroup.memberships === null || poems === null}
	<p class="info">{t('common.loading')}</p>
{:else if cards.length === 0}
	<p class="card info">{search ? t('archive.noMatch') : t('archive.none')}</p>
{:else}
	<p class="info small summary">
		{#if poemCount > 0}{t('archive.poemCount', { count: poemCount })}{/if}
		{#if revealedEvent}
			{poemCount > 0 ? '·' : ''} {t('archive.giftsRevealed')}{/if}
	</p>
	<ul class="cards">
		{#each cards as card (card.hid)}
			<li class="card">
				<header class="card-head">
					<h2>{clean(card.name)}</h2>
					<span class="info small">{counts(card)}</span>
				</header>
				{#each card.people as { person, entries } (person)}
					<section>
						{#if person}
							<h3 class="person">{clean(person)}</h3>
						{:else if card.people.length > 1}
							<h3 class="person">{t('archive.together')}</h3>
						{/if}
						<ul class="rows">
							{#each rows(entries) as row (row.key)}
								<li>
									{#if row.poem}
										{@const p = row.poem}
										<button type="button" class="row" onclick={() => (reading = p)}>
											<span class="badge poem"><Icon name="feather" size={18} /></span>
											<span class="text">
												<span class="name">{row.name}</span>
												{#if row.meta}<span class="meta">{row.meta}</span>{/if}
											</span>
											<Icon name="chevron-right" size={18} />
										</button>
									{:else}
										<div class="row">
											<span class="badge"><Icon name="gift" size={18} /></span>
											<span class="text">
												<span class="name">{row.name}</span>
												{#if row.meta}<span class="meta">{row.meta}</span>{/if}
											</span>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/each}
			</li>
		{/each}
	</ul>
{/if}

{#if reading}
	<PoemReader
		title={reading.title}
		text={reading.text}
		heading={t('archive.forLine', {
			name: clean(reading.forWhom),
			group: groupName(reading.groupId)
		})}
		signature={signature(reading)}
		onclose={() => (reading = null)}
	>
		{#snippet tools()}
			{@const p = reading}
			{#if p?.original}
				<IconButton icon="file" label={t('archive.original')} onclick={() => openOriginal(p)} />
			{/if}
			{#if p && mayEdit(p)}
				<a
					class="icon-link"
					href={resolve('/archive/[gid]/[pid]', { gid: p.groupId, pid: p.id })}
					aria-label={t('wish.edit')}
					title={t('wish.edit')}
				>
					<Icon name="pencil" />
				</a>
			{/if}
		{/snippet}
	</PoemReader>
{/if}

<style>
	.group-choice {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin-bottom: 0.75rem;
	}
	.group-choice .label {
		font-size: 0.85rem;
		color: var(--muted);
	}
	.group-choice select {
		font-weight: 700;
	}
	.search {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 0 0.75rem;
		color: var(--muted);
		margin-bottom: 0.75rem;
	}
	.search input {
		border: none;
		width: auto;
		min-width: 0;
		background: transparent;
		flex: 1;
		padding: 0.6rem 0;
		outline: none;
	}
	.summary {
		margin: 0 0 0.5rem;
	}
	.cards {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.card-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 0.4rem;
	}
	h2 {
		font-size: 1.1rem;
		margin: 0;
	}
	.person {
		margin: 0.25rem 0 0;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--red);
	}
	.rows {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.rows > li:last-child .row {
		padding-bottom: 0;
	}
	.rows > li + li {
		border-top: 1px solid var(--border);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		padding: 0.6rem 0;
		border: none;
		background: none;
		color: var(--muted);
		font: inherit;
		text-align: left;
	}
	button.row {
		cursor: pointer;
	}
	button.row:hover .name {
		color: var(--red);
	}
	.badge {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 50%;
		background: var(--bg);
		color: var(--muted);
	}
	.badge.poem {
		background: color-mix(in srgb, var(--red) 10%, transparent);
		color: var(--red);
	}
	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
	.name {
		color: var(--text);
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: 0.85rem;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.small {
		font-size: 0.85rem;
	}
</style>
