<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import GroupName from '#lib/GroupName.svelte';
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
	 * The poem archive of all my groups: poems of earlier groups typed in by hand, and each group's
	 * poems once an admin put them in the archive. By group (newest pakjesavond first), then by
	 * recipient.
	 */
	const memberships = $derived(activeGroup.memberships ?? []);
	let groups = $state<Record<string, Group | null>>({});
	let poems = $state<Record<string, ArchivePoem[]>>({});
	let error = $state('');

	$effect(() => {
		const stops = memberships.flatMap((m) => [
			watchGroup(m.groupId, (g) => (groups[m.groupId] = g)),
			watchArchive(
				m.groupId,
				(p) => (poems[m.groupId] = p),
				(e) => {
					console.error(e);
					error = t('poems.loadFailed');
				}
			)
		]);
		return () => stops.forEach((stop) => stop());
	});

	// Each group's event: its date (newest group first) and whether the gifts were revealed.
	let events = $state<Record<string, SintEvent | null>>({});
	$effect(() => {
		const stops = Object.entries(groups).flatMap(([gid, g]) =>
			g?.currentEventId ? [watchEvent(gid, g.currentEventId, (e) => (events[gid] = e))] : []
		);
		return () => stops.forEach((stop) => stop());
	});
	const dateOf = (gid: string) => events[gid]?.celebrationAt?.getTime() ?? 0;

	// Revealed gifts (after the evening, by an admin): who got what from whom, per group.
	let gifts = $state<Record<string, Gift[]>>({});
	let names = $state<Record<string, { households: Household[]; members: Member[] }>>({});
	/** Groups whose gifts are revealed, as "groupId/eventId" (a stable key for the effect). */
	const revealedKeys = $derived(
		Object.entries(events)
			.filter(([gid, e]) => e?.giftsRevealed && groups[gid]?.currentEventId)
			.map(([gid]) => `${gid}/${groups[gid]?.currentEventId}`)
			.join(',')
	);
	$effect(() => {
		const keys = revealedKeys ? revealedKeys.split(',') : [];
		const stops = untrack(() =>
			keys.flatMap((key) => {
				const [gid, eid] = key.split('/');
				let normal: Gift[] = [];
				let secret: Gift[] = [];
				const set = () => (gifts[gid] = [...normal, ...secret]);
				names[gid] = { households: [], members: [] };
				return [
					watchEventGifts(gid, eid, (g) => ((normal = g), set())),
					watchAllSecretGifts(gid, eid, (g) => ((secret = g), set())),
					watchHouseholds(gid, (h) => (names[gid].households = h)),
					watchMembers(gid, (m) => (names[gid].members = m))
				];
			})
		);
		return () => {
			stops.forEach((stop) => stop());
			// Hidden again (switched off): drop what was shown.
			for (const key of keys) delete gifts[key.split('/')[0]];
		};
	});
	const householdName = (gid: string, hid: string) =>
		names[gid]?.households.find((h) => h.id === hid)?.name ?? '';
	const giverOf = (gid: string, g: Gift) =>
		g.secret
			? (names[gid]?.members.find((m) => m.id === g.givenBy)?.displayName ?? '')
			: householdName(gid, g.buyerHouseholdId);
	/** The archived poem that goes with a gift. */
	const poemFor = (gid: string, g: Gift) => (poems[gid] ?? []).find((p) => p.giftId === g.id);

	const loaded = $derived(
		activeGroup.memberships !== null && memberships.every((m) => poems[m.groupId])
	);
	/** Groups where I may type in poems; the active group first. */
	const writable = $derived(
		memberships
			.filter((m) => canArchive(groups[m.groupId], m))
			.sort(
				(a, b) =>
					Number(b.groupId === activeGroup.groupId) - Number(a.groupId === activeGroup.groupId)
			)
	);
	let search = $state('');
	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

	const shown = $derived.by(() => {
		const q = norm(search.trim());
		return Object.values(poems)
			.flat()
			.filter(
				(p) =>
					!q ||
					[p.forWhom, p.from, p.title, p.text, p.giftName ?? ''].some((x) => norm(x).includes(q))
			);
	});
	const groupName = (gid: string) => groups[gid]?.name ?? '';
	/** Revealed gifts per recipient, filtered by the search too. */
	/**
	 * Revealed gifts per household (a card each), inside per person ("wie precies") when given:
	 * gifts for the whole household first, then per name. Filtered by the search too.
	 */
	const giftsByRecipient = (gid: string) => {
		const q = norm(search.trim());
		const list = (gifts[gid] ?? [])
			.map((g) => ({
				g,
				household: householdName(gid, g.recipientHouseholdId),
				name: g.forWhom?.trim() ?? '',
				from: giverOf(gid, g),
				poem: poemFor(gid, g)
			}))
			.filter(
				({ g, household, name, from, poem }) =>
					!q ||
					[
						g.name,
						household,
						name,
						from,
						poem?.title ?? '',
						poem?.text ?? '',
						poem?.from ?? ''
					].some((x) => norm(x).includes(q))
			);
		return Object.entries(Object.groupBy(list, (x) => x.household))
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([household, items]) => ({
				household,
				people: Object.entries(Object.groupBy(items ?? [], (x) => x.name))
					.sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
					.map(([name, gifts]) => ({
						name,
						gifts: (gifts ?? []).sort((a, b) => a.g.name.localeCompare(b.g.name))
					}))
			}));
	};
	const byGroup = $derived(
		[...new Set([...shown.map((p) => p.groupId), ...Object.keys(gifts)])]
			.map((gid) => {
				// Once the gifts are revealed, a poem that goes with a gift is shown in its gift card.
				const giftIds = new Set((gifts[gid] ?? []).map((g) => g.id));
				const all = shown.filter((p) => p.groupId === gid);
				return {
					gid,
					count: all.length,
					list: all
						.filter((p) => !(p.giftId && giftIds.has(p.giftId)))
						.sort((a, b) => a.forWhom.localeCompare(b.forWhom) || a.title.localeCompare(b.title)),
					received: giftsByRecipient(gid)
				};
			})
			.filter((x) => x.list.length > 0 || x.received.length > 0)
			.sort(
				(a, b) => dateOf(b.gid) - dateOf(a.gid) || groupName(b.gid).localeCompare(groupName(a.gid))
			)
	);
	/** Signed "Sint" when read aloud; in the archive the writers are shown too. */
	const signature = (p: ArchivePoem) =>
		p.from ? `${t('poems.sint')} (${t('archive.writtenBy', { name: p.from })})` : t('poems.sint');
	const mayEdit = (p: ArchivePoem) =>
		!p.sourceEventId &&
		canArchive(
			groups[p.groupId],
			memberships.find((m) => m.groupId === p.groupId)
		);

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

<label class="search">
	<Icon name="search" size={18} />
	<input type="search" placeholder={t('archive.search')} bind:value={search} />
</label>

{#if !loaded}
	<p class="info">{t('common.loading')}</p>
{:else if byGroup.length === 0}
	<p class="card info">{search ? t('archive.noMatch') : t('archive.none')}</p>
{:else}
	{#each byGroup as { gid, count, list, received } (gid)}
		<h2>
			<GroupName {gid} />
			{#if count > 0}<span class="count">{t('archive.count', { count })}</span>{/if}
		</h2>
		{#if list.length > 0}
			<ul class="list">
				{#each list as p (p.groupId + p.id)}
					<li class="card row">
						<button type="button" class="open" onclick={() => (reading = p)}>
							<strong>{p.title || t('gifts.for', { name: p.forWhom })}</strong>
							<span class="meta">
								{#if p.title}<span>{t('gifts.for', { name: p.forWhom })}</span>{/if}
								{#if p.giftName}
									<span class="gift"><Icon name="gift" size={14} /> {p.giftName}</span>
								{/if}
								{#if p.from}<span class="info">
										{t('archive.writtenBy', { name: p.from })}
									</span>{/if}
							</span>
						</button>
						{#if p.original}
							<IconButton
								icon="file"
								label={t('archive.original')}
								onclick={() => openOriginal(p)}
							/>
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
					</li>
				{/each}
			</ul>
		{/if}
		{#if received.length > 0}
			<h3><Icon name="gift" size={18} /> {t('gifts.revealedTitle')}</h3>
			<ul class="list">
				{#each received as { household, people } (household)}
					<li class="card">
						<strong>{household}</strong>
						{#each people as { name, gifts: items } (name)}
							{#if name}<p class="person">{name}</p>{/if}
							<ul class="gift-list">
								{#each items as { g, from, poem } (g.id)}
									<li>
										<span class="gift-row">
											<span class="grow">
												{g.name}
												{#if from}<span class="info small">
														· {t('gifts.from', { name: from })}
													</span>{/if}
											</span>
										</span>
										{#if poem}
											<button type="button" class="gift-poem" onclick={() => (reading = poem)}>
												<Icon name="feather" size={16} />
												<span class="grow">
													{poem.title || t('gifts.readPoem')}
													{#if poem.from}<span class="info small">
															· {t('archive.writtenBy', { name: poem.from })}
														</span>{/if}
												</span>
												<Icon name="book" size={16} />
											</button>
										{/if}
									</li>
								{/each}
							</ul>
						{/each}
					</li>
				{/each}
			</ul>
		{/if}
	{/each}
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
	h3 {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 1rem;
		margin: 1rem 0 0.5rem;
	}
	.person {
		margin: 0.6rem 0 0;
		font-size: 0.85rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: var(--muted);
	}
	.gift-list {
		list-style: none;
		padding: 0;
		margin: 0.35rem 0 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.gift-list li {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.3rem 0;
	}
	.gift-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.gift-poem {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin-left: 0.75rem;
		padding: 0.35rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: var(--bg);
		color: var(--red);
		font: inherit;
		font-size: 0.9rem;
		text-align: left;
		cursor: pointer;
	}
	.gift-poem .grow {
		color: var(--text);
	}
	.gift-list .grow {
		flex: 1;
		min-width: 0;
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
	h2 {
		font-size: 1.2rem;
		margin: 1.5rem 0 0.5rem;
		color: var(--red);
	}
	.count {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--muted);
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.open {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.2rem;
		background: none;
		border: none;
		padding: 0;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.9rem;
	}
	.gift {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		font-weight: 600;
	}
	.icon-link {
		margin: 0;
	}
</style>
