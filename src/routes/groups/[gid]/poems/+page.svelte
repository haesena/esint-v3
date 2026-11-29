<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ForWhom from '#lib/ForWhom.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PoemReader from '#lib/PoemReader.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { ensureCurrentEvent } from '#lib/gifts.js';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import type { Gift, Group, Household, Member, Poem, PublishedPoem } from '#lib/model.js';
	import {
		publishPoems,
		watchOurPoems,
		watchPublishedPoems,
		watchSecretPoems
	} from '#lib/poems.js';
	import { watchSecretGifts } from '#lib/gifts.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null>(null);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let ours = $state<Poem[] | null>(null);
	let published = $state<PublishedPoem[]>([]);
	let open = $state<boolean | null>(null);
	let error = $state('');

	$effect(() => watchGroup(gid, (g) => (group = g)));
	$effect(() => watchMembers(gid, (m) => (members = m)));
	$effect(() => watchHouseholds(gid, (h) => (households = h)));

	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	const eventId = $derived(group?.currentEventId ?? null);

	$effect(() => {
		if (me && group && !eventId) {
			ensureCurrentEvent(gid).catch((e: unknown) => console.error('No current event', e));
		}
	});
	$effect(() => {
		if (!me || !eventId) return;
		return watchOurPoems(
			gid,
			eventId,
			me.householdId,
			(p) =>
				(ours = p.sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0))),
			(e) => {
				console.error(e);
				error = t('poems.loadFailed');
			}
		);
	});

	// My secret poems (for secret gifts to someone in our own household).
	let secretPoems = $state<Poem[]>([]);
	let secretGifts = $state<Gift[]>([]);
	$effect(() => {
		const uid = session.user?.uid;
		if (!me || !eventId || !uid) return;
		const a = watchSecretPoems(gid, eventId, uid, (p) => (secretPoems = p));
		const b = watchSecretGifts(gid, eventId, uid, (g) => (secretGifts = g));
		return () => {
			a();
			b();
		};
	});
	const secretGiftName = (id: string | null) =>
		id ? secretGifts.find((g) => g.id === id)?.name : undefined;

	// From pakjesavond on: publish the finished poems, then show them.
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

	let gifts = $state<Gift[]>([]);
	$effect(() => {
		if (!me || !eventId) return;
		return watchOurGifts(gid, eventId, me.householdId, (g) => (gifts = g));
	});
	const giftName = (id: string | null) => (id ? gifts.find((g) => g.id === id)?.name : undefined);

	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';
	const memberName = (mid: string) => members.find((m) => m.id === mid)?.displayName ?? '';
	const when = (d: Date | null) =>
		d ? formatDate(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

	let reading = $state<PublishedPoem | null>(null);
</script>

<svelte:head><title>{t('poems.title')} · eSint</title></svelte:head>

<p>
	<a
		class="icon-link"
		href={resolve('/groups/[gid]', { gid })}
		aria-label={t('group.title')}
		title={t('group.title')}
	>
		<Icon name="arrow-left" />
	</a>
</p>

<div class="title-row">
	<h1>{t('poems.title')}</h1>
	{#if me && eventId}
		<IconButton
			icon="plus"
			variant="primary"
			label={t('poems.new')}
			onclick={() => goto(resolve('/groups/[gid]/poems/[pid]', { gid, pid: 'new' }))}
		/>
	{/if}
</div>
<p class="info">{t('poems.privateHint')}</p>
{#if error}<p class="error">{error}</p>{/if}

<h2>{t('poems.ours')}</h2>
{#if ours === null}
	<p class="info">{t('common.loading')}</p>
{:else if ours.length === 0}
	<p class="card info">{t('poems.none')}</p>
{:else}
	<ul class="list">
		{#each ours as p (p.id)}
			<li>
				<a class="card poem" href={resolve('/groups/[gid]/poems/[pid]', { gid, pid: p.id })}>
					<span class="grow">
						<strong>{p.title || t('poems.untitled')}</strong>
						<span class="meta">
							{#if giftName(p.giftId)}
								<span class="gift"><Icon name="gift" size={14} /> {giftName(p.giftId)}</span>
							{/if}
							{t('gifts.for', { name: householdName(p.recipientHouseholdId) })}
							{#if p.forWhom}<ForWhom name={p.forWhom} />{/if}
						</span>
						{#if !giftName(p.giftId)}
							<span class="warn small">{t('poems.noGiftYet')}</span>
						{/if}
						<span class="info small">
							{t('poems.lastEdited', { name: memberName(p.updatedBy), date: when(p.updatedAt) })}
						</span>
					</span>
					<span class="badge" class:ready={p.status === 'ready'}>
						{p.status === 'ready' ? t('poems.ready') : t('poems.draft')}
					</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

{#if secretPoems.length > 0}
	<h2 class="secret-title"><Icon name="eye-off" size={18} /> {t('poems.secretSection')}</h2>
	<ul class="list">
		{#each secretPoems as p (p.id)}
			<li>
				<!-- Resolved route plus ?secret=1. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					class="card poem secret"
					href={`${resolve('/groups/[gid]/poems/[pid]', { gid, pid: p.id })}?secret=1`}
				>
					<span class="grow">
						<strong>{p.title || t('poems.untitled')}</strong>
						<span class="meta">
							{#if secretGiftName(p.giftId)}
								<span class="gift"><Icon name="gift" size={14} /> {secretGiftName(p.giftId)}</span>
							{/if}
							{#if p.forWhom}<ForWhom name={p.forWhom} />{/if}
						</span>
					</span>
					<span class="badge" class:ready={p.status === 'ready'}>
						{p.status === 'ready' ? t('poems.ready') : t('poems.draft')}
					</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
{/if}

<h2>{t('poems.fromSint')}</h2>
{#if open === false}
	<p class="info">{t('poems.fromSintLater')}</p>
{:else if open && published.length === 0}
	<p class="info">{t('poems.noneFromSint')}</p>
{:else if open}
	<ul class="list">
		{#each published as p (p.id)}
			<li>
				<button type="button" class="card poem" onclick={() => (reading = p)}>
					<span class="grow">
						<strong>{p.title || t('poems.untitled')}</strong>
						<span class="meta">
							{#if p.giftName}
								<span class="gift"><Icon name="gift" size={14} /> {p.giftName}</span>
							{/if}
							{t('gifts.for', { name: householdName(p.recipientHouseholdId) })}
							{#if p.forWhom}<ForWhom name={p.forWhom} />{/if}
						</span>
						<span class="info small">
							{p.authorName ??
								(p.authorHouseholdId ? householdName(p.authorHouseholdId) : t('poems.sint'))}
						</span>
					</span>
					<Icon name="book" />
				</button>
			</li>
		{/each}
	</ul>
{/if}

{#if reading}
	<PoemReader
		title={reading.title}
		text={reading.text}
		heading={t('gifts.for', {
			name: reading.forWhom ?? householdName(reading.recipientHouseholdId)
		})}
		signature={reading.authorName ??
			(reading.authorHouseholdId ? householdName(reading.authorHouseholdId) : t('poems.sint'))}
		onclose={() => (reading = null)}
	/>
{/if}

<style>
	h1 {
		color: var(--red);
		margin: 0.25rem 0;
	}
	h2 {
		font-size: 1.1rem;
		margin: 1.5rem 0 0.5rem;
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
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
		text-decoration: none;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	button.poem {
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
	.small {
		font-size: 0.8rem;
	}
	.secret-title {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.secret {
		border-style: dashed;
	}
	.gift {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		font-weight: 600;
	}
	.warn {
		color: var(--red);
		font-weight: 600;
	}
	.badge {
		font-size: 0.75rem;
		font-weight: 700;
		color: #fff;
		background: var(--muted);
		border-radius: 999px;
		padding: 0.1rem 0.5rem;
		white-space: nowrap;
	}
	.badge.ready {
		background: var(--red);
	}
</style>
