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
		!name?.trim() || lc(name) === lc(householdName(hid)) ? '' : name.trim();

	/** The person a poem was for: the chosen member, or the name typed in. */
	const poemPerson = (p: ArchivePoem, hid: string) =>
		personOf(members.find((m) => m.id === p.memberId)?.displayName ?? p.forWhom, hid);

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

{#snippet poemLine(p: ArchivePoem)}
	<div class="poem-line">
		<button type="button" class="poem-open" onclick={() => (reading = p)}>
			<Icon name="feather" size={16} />
			<span class="grow">
				<span class="poem-title">{p.title || t('gifts.readPoem')}</span>
				{#if p.from}<span class="info small">
						· {t('archive.writtenBy', { name: p.from })}
					</span>{/if}
			</span>
		</button>
		{#if p.original}
			<IconButton icon="file" label={t('archive.original')} onclick={() => openOriginal(p)} />
		{/if}
		{#if mayEdit(p)}
			<a
				class="icon-link"
				href={resolve('/archive/[gid]/[pid]', { gid: p.groupId, pid: p.id })}
				aria-label={t('wish.edit')}
				title={t('wish.edit')}
			>
				<Icon name="pencil" />
			</a>
		{/if}
	</div>
{/snippet}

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
				<h2>{card.name}</h2>
				{#each card.people as { person, entries } (person)}
					{#if person}<p class="person">{person}</p>{/if}
					<ul class="entries">
						{#each entries as entry, i (entry.gift?.id ?? entry.poems[0]?.id ?? i)}
							<li>
								{#if entry.gift}
									<div class="gift-line">
										<Icon name="gift" size={16} />
										<span class="grow">
											{entry.gift.name}
											{#if entry.from}<span class="info small">
													· {t('gifts.from', { name: entry.from })}
												</span>{/if}
										</span>
									</div>
									{#each entry.poems as p (p.id)}
										<div class="under-gift">{@render poemLine(p)}</div>
									{/each}
								{:else}
									{#each entry.poems as p (p.id)}
										{#if p.giftName}
											<!-- A gift typed in by hand (not in the app): shown like the others. -->
											<div class="gift-line">
												<Icon name="gift" size={16} />
												<span class="grow">{p.giftName}</span>
											</div>
											<div class="under-gift">{@render poemLine(p)}</div>
										{:else}
											{@render poemLine(p)}
										{/if}
									{/each}
								{/if}
							</li>
						{/each}
					</ul>
				{/each}
			</li>
		{/each}
	</ul>
{/if}

{#if reading}
	<PoemReader
		title={reading.title}
		text={reading.text}
		heading={t('archive.forLine', { name: reading.forWhom, group: groupName(reading.groupId) })}
		signature={signature(reading)}
		onclose={() => (reading = null)}
	/>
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
	h2 {
		font-size: 1.1rem;
		margin: 0 0 0.25rem;
		color: var(--red);
	}
	.person {
		margin: 0.75rem 0 0.15rem;
		font-size: 0.8rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: var(--muted);
	}
	.entries {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
	}
	.entries > li {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--border);
	}
	.entries > li:last-child {
		border-bottom: none;
	}
	.gift-line {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2rem;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.under-gift {
		margin-left: 1.5rem;
	}
	.poem-line {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.poem-open {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0;
		border: none;
		background: none;
		color: var(--red);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.poem-open .grow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.4rem;
		color: var(--text);
	}
	.poem-title {
		font-style: italic;
	}
	.small {
		font-size: 0.85rem;
	}
	.icon-link {
		margin: 0;
	}
</style>
