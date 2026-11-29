<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/Icon.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import PoemReader from '#lib/PoemReader.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { watchGroup, watchHouseholds } from '#lib/groups.js';
	import type { Group, Household, PublishedPoem } from '#lib/model.js';
	import { publishPoems, watchPublishedPoems } from '#lib/poems.js';

	/** All poems of the group, once an admin has shared them (after the evening), by recipient. */
	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null>(null);
	let households = $state<Household[]>([]);
	let published = $state<PublishedPoem[]>([]);
	let open = $state<boolean | null>(null);

	$effect(() => watchGroup(gid, (g) => (group = g)));
	$effect(() => watchHouseholds(gid, (h) => (households = h)));
	const eventId = $derived(group?.currentEventId ?? null);

	onMount(() => {
		publishPoems(gid)
			.then((r) => (open = r.open))
			.catch((e: unknown) => {
				console.error('Could not publish poems', e);
				open = false;
			});
	});
	$effect(() => {
		if (!open || !eventId) return;
		return watchPublishedPoems(gid, eventId, (p) => (published = p));
	});

	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';
	/** Who the poem is for: the person ("wie precies") or else the household. */
	const recipientOf = (p: PublishedPoem) => p.forWhom || householdName(p.recipientHouseholdId);
	const byRecipient = $derived(
		Object.entries(Object.groupBy(published, recipientOf)).sort(([a], [b]) => a.localeCompare(b))
	);
	const signature = (p: PublishedPoem) =>
		p.authorName ?? (p.authorHouseholdId ? householdName(p.authorHouseholdId) : t('poems.sint'));

	let reading = $state<PublishedPoem | null>(null);
</script>

<svelte:head><title>{t('poems.all')} · eSint</title></svelte:head>

<p>
	<a
		class="icon-link"
		href={resolve('/groups/[gid]/poems', { gid })}
		aria-label={t('poems.title')}
		title={t('poems.title')}
	>
		<Icon name="arrow-left" />
	</a>
</p>
<PageHeader {gid} title={t('poems.all')} />

{#if open === null}
	<p class="info">{t('common.loading')}</p>
{:else if !open}
	<p class="card info">{t('poems.fromSintLater')}</p>
{:else if published.length === 0}
	<p class="card info">{t('poems.noneFromSint')}</p>
{:else}
	{#each byRecipient as [name, list] (name)}
		<h2>{t('gifts.for', { name })}</h2>
		<ul class="list">
			{#each list ?? [] as p (p.id)}
				<li>
					<button type="button" class="card poem" onclick={() => (reading = p)}>
						<span class="grow">
							{#if p.title}<strong>{p.title}</strong>{/if}
							<span class="meta">
								{#if p.giftName}
									<span class="gift"><Icon name="gift" size={14} /> {p.giftName}</span>
								{/if}
								{#if p.forWhom}
									<span class="info">{householdName(p.recipientHouseholdId)}</span>
								{/if}
							</span>
							<span class="info small">{signature(p)}</span>
						</span>
						<Icon name="book" />
					</button>
				</li>
			{/each}
		</ul>
	{/each}
{/if}

{#if reading}
	<PoemReader
		title={reading.title}
		text={reading.text}
		heading={t('gifts.for', { name: recipientOf(reading) })}
		signature={signature(reading)}
		onclose={() => (reading = null)}
	/>
{/if}

<style>
	h2 {
		font-size: 1.1rem;
		margin: 1.25rem 0 0.5rem;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.poem {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		box-sizing: border-box;
		text-align: left;
		color: var(--text);
		font: inherit;
		cursor: pointer;
		border: 1px solid var(--border);
	}
	.grow {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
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
	.small {
		font-size: 0.8rem;
	}
</style>
