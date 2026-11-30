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
	import { watchGroup } from '#lib/groups.js';
	import { t } from '#lib/i18n/index.svelte.js';
	import type { ArchivePoem, Group } from '#lib/model.js';

	/**
	 * The poem archive of all my groups: poems of earlier years typed in by hand, and each year's
	 * poems once an admin put them in the archive. By year (newest first), then by recipient.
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
	const manyGroups = $derived(memberships.length > 1);

	let filterGroup = $state('');
	let search = $state('');
	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

	const shown = $derived.by(() => {
		const q = norm(search.trim());
		return Object.values(poems)
			.flat()
			.filter((p) => !filterGroup || p.groupId === filterGroup)
			.filter(
				(p) =>
					!q ||
					[p.forWhom, p.from, p.title, p.text, p.giftName ?? '', String(p.year)].some((x) =>
						norm(x).includes(q)
					)
			);
	});
	const byYear = $derived(
		Object.entries(Object.groupBy(shown, (p) => String(p.year)))
			.sort(([a], [b]) => Number(b) - Number(a))
			.map(([year, list]) => ({
				year,
				list: (list ?? []).sort(
					(a, b) => a.forWhom.localeCompare(b.forWhom) || a.title.localeCompare(b.title)
				)
			}))
	);

	const signature = (p: ArchivePoem) => p.from || t('poems.sint');
	const mayEdit = (p: ArchivePoem) =>
		!p.sourceEventId &&
		canArchive(
			groups[p.groupId],
			memberships.find((m) => m.groupId === p.groupId)
		);

	let reading = $state<ArchivePoem | null>(null);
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

{#if manyGroups}
	<div class="chips" role="group" aria-label={t('archive.group')}>
		<button type="button" class:on={!filterGroup} onclick={() => (filterGroup = '')}>
			{t('archive.allGroups')}
		</button>
		{#each memberships as m (m.groupId)}
			<button
				type="button"
				class:on={filterGroup === m.groupId}
				onclick={() => (filterGroup = m.groupId)}
			>
				<GroupName gid={m.groupId} />
			</button>
		{/each}
	</div>
{/if}

{#if !loaded}
	<p class="info">{t('common.loading')}</p>
{:else if shown.length === 0}
	<p class="card info">{search || filterGroup ? t('archive.noMatch') : t('archive.none')}</p>
{:else}
	{#each byYear as { year, list } (year)}
		<h2>{year} <span class="count">{t('archive.count', { count: list.length })}</span></h2>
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
							<span class="info">– {signature(p)}</span>
							{#if manyGroups}
								<span class="group-label"><GroupName gid={p.groupId} /></span>
							{/if}
						</span>
					</button>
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
		heading={t('archive.forLine', { name: reading.forWhom, year: reading.year })}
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
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-bottom: 0.75rem;
	}
	.chips button {
		border-radius: 999px;
		padding: 0.25rem 0.75rem;
		font-size: 0.85rem;
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border);
	}
	.chips button.on {
		background: var(--red);
		border-color: var(--red);
		color: #fff;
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
	.group-label {
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		color: var(--muted);
	}
	.icon-link {
		margin: 0;
	}
</style>
