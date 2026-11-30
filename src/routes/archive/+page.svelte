<script lang="ts">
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
	import { watchEvent, watchGroup } from '#lib/groups.js';
	import { t } from '#lib/i18n/index.svelte.js';
	import type { ArchivePoem, Group } from '#lib/model.js';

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

	// Pakjesavond of each group, to show the newest group first.
	let dates = $state<Record<string, number>>({});
	$effect(() => {
		const stops = Object.entries(groups).flatMap(([gid, g]) =>
			g?.currentEventId
				? [
						watchEvent(
							gid,
							g.currentEventId,
							(e) => (dates[gid] = e?.celebrationAt?.getTime() ?? 0)
						)
					]
				: []
		);
		return () => stops.forEach((stop) => stop());
	});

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
	const byGroup = $derived(
		Object.entries(Object.groupBy(shown, (p) => p.groupId))
			.sort(
				([a], [b]) => (dates[b] ?? 0) - (dates[a] ?? 0) || groupName(b).localeCompare(groupName(a))
			)
			.map(([gid, list]) => ({
				gid,
				list: (list ?? []).sort(
					(a, b) => a.forWhom.localeCompare(b.forWhom) || a.title.localeCompare(b.title)
				)
			}))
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
{:else if shown.length === 0}
	<p class="card info">{search ? t('archive.noMatch') : t('archive.none')}</p>
{:else}
	{#each byGroup as { gid, list } (gid)}
		<h2>
			<GroupName {gid} /> <span class="count">{t('archive.count', { count: list.length })}</span>
		</h2>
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
							{#if p.from}<span class="info">{t('archive.writtenBy', { name: p.from })}</span>{/if}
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
				</li>
			{/each}
		</ul>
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
