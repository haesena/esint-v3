<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import GroupName from '#lib/GroupName.svelte';
	import { countdown, isTheEvening } from '#lib/countdown.js';
	import { countOurGifts, countWishes, watchEvent, watchGroup } from '#lib/groups.js';
	import { activeGroup as active$ } from '#lib/activeGroup.svelte.js';
	import { ensureCurrentEvent } from '#lib/gifts.js';
	import type { Group, SintEvent } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	let now = $state(new Date());

	// The active group (chosen under Groepen, else the first one): its dashboard.
	const memberships = $derived(active$.memberships);
	const error = $derived(active$.error);
	const active = $derived(active$.member);

	let activeGroup = $state<Group | null>(null);
	let wishCount = $state<number | null>(null);
	let giftCount = $state<number | null>(null);

	$effect(() => {
		const gid = active?.groupId;
		activeGroup = null;
		if (!gid) return;
		return watchGroup(gid, (g) => (activeGroup = g));
	});
	$effect(() => {
		const a = active;
		wishCount = null;
		if (!a) return;
		countWishes(a.groupId, a.householdId)
			.then((n) => (wishCount = n))
			.catch((e: unknown) => console.error('Could not count wishes', e));
	});
	$effect(() => {
		const a = active;
		const eventId = activeGroup?.id === a?.groupId ? activeGroup?.currentEventId : undefined;
		giftCount = null;
		if (!a || !activeGroup) return;
		if (!eventId) {
			ensureCurrentEvent(a.groupId).catch((e: unknown) => console.error('No current event', e));
			return;
		}
		countOurGifts(a.groupId, eventId, a.householdId)
			.then((n) => (giftCount = n))
			.catch((e: unknown) => console.error('Could not count gifts', e));
	});

	// Countdown to pakjesavond of the active group (set by its admins under Beheer).
	let sintEvent = $state<SintEvent | null>(null);
	$effect(() => {
		const gid = active?.groupId;
		const eventId = activeGroup?.id === gid ? activeGroup?.currentEventId : undefined;
		sintEvent = null;
		if (!gid || !eventId) return;
		return watchEvent(gid, eventId, (e) => (sintEvent = e));
	});
	const target = $derived(sintEvent?.celebrationAt ?? null);
	const left = $derived(target ? countdown(target, now) : null);
	const longDate = (d: Date) =>
		formatDate(d, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			hour: '2-digit',
			minute: '2-digit'
		});

	onMount(() => {
		const timer = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>eSint</title></svelte:head>

<h1>{t('home.greeting', { name: session.name })}</h1>

{#if active}
	<!-- Always the same place and height, also while loading, so nothing jumps. -->
	<div class="card countdown">
		{#if !sintEvent}
			<p class="info">…</p>
		{:else if !target || !left}
			<p>{t('event.noDate')}</p>
			{#if active.role === 'admin'}
				<p>
					<a href={resolve('/groups/[gid]/manage', { gid: active.groupId })}>
						{t('event.setDate')}
					</a>
				</p>
			{/if}
		{:else if isTheEvening(target, now)}
			<p class="evening">{t('home.itsTheEvening')}</p>
		{:else if left.passed}
			<p class="info">{t('event.was', { date: longDate(target) })}</p>
		{:else}
			<p class="numbers">
				<span><strong>{left.days}</strong> {left.days === 1 ? t('home.day') : t('home.days')}</span>
				<span><strong>{left.hours}</strong> {t('home.hours')}</span>
				<span><strong>{left.minutes}</strong> {t('home.minutes')}</span>
			</p>
			<p class="info">{t('home.untilTheEvening')}</p>
			<p class="info small">{longDate(target)}</p>
		{/if}
	</div>
{/if}

{#if error}
	<p class="error">{error}</p>
{:else if memberships === null || !active$.ready}
	<p class="info">{t('common.loading')}</p>
{:else if active}
	<div class="group-row">
		<h2>
			<a class="group-link" href={resolve('/groups/[gid]', { gid: active.groupId })}>
				<GroupName gid={active.groupId} />
			</a>
		</h2>
		{#if (memberships?.length ?? 0) > 1}
			<a class="small" href={resolve('/groups')}>{t('groups.switch')}</a>
		{/if}
	</div>
	<div class="tiles">
		<a
			class="card tile"
			href={resolve('/groups/[gid]/households/[hid]', {
				gid: active.groupId,
				hid: active.householdId
			})}
		>
			<Icon name="list-check" size={28} />
			<strong>{t('home.myWishlist')}</strong>
			<span class="info small">
				{wishCount === null
					? '…'
					: wishCount === 1
						? t('home.wishesOne')
						: t('home.wishesMany', { count: wishCount })}
			</span>
		</a>
		<a class="card tile" href={resolve('/groups/[gid]/gifts', { gid: active.groupId })}>
			<Icon name="gift" size={28} />
			<strong>{t('group.archiveGifts')}</strong>
			<span class="info small">
				{giftCount === null
					? '…'
					: giftCount === 1
						? t('home.giftsOne')
						: t('home.giftsMany', { count: giftCount })}
			</span>
		</a>
		<a class="card tile wide" href={resolve('/groups/[gid]/poems', { gid: active.groupId })}>
			<Icon name="feather" size={28} />
			<strong>{t('poems.title')}</strong>
		</a>
		{#if sintEvent?.poemsShared}
			<a class="card tile wide" href={resolve('/groups/[gid]/poems/all', { gid: active.groupId })}>
				<Icon name="book" size={28} />
				<strong>{t('poems.all')}</strong>
			</a>
		{/if}
	</div>
	<p>
		<a class="with-icon" href={resolve('/groups/[gid]', { gid: active.groupId })}>
			<Icon name="users" />
			{t('home.allWishlists')}
		</a>
	</p>
{/if}

{#if memberships?.length === 0}
	<p class="card info">{t('home.noGroups')}</p>
	<p>
		<a class="button" href={resolve('/groups/new')}>{t('home.newGroup')}</a>
	</p>
{/if}

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1.1rem;
		margin: 0;
	}
	h2 .group-link {
		color: var(--text);
		text-decoration: none;
	}
	h2:has(.group-link) {
		margin: 1.5rem 0 0.75rem;
	}
	.tiles {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	.tile.wide {
		grid-column: span 2;
		flex-direction: row;
		align-items: center;
		gap: 0.75rem;
	}
	.tile.wide :global(.icon) {
		margin-bottom: 0;
	}
	.tile {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		text-decoration: none;
		color: var(--text);
	}
	.tile :global(.icon) {
		color: var(--red);
		margin-bottom: 0.25rem;
	}
	.small {
		font-size: 0.85rem;
	}
	.countdown {
		text-align: center;
		min-height: 8.5rem;
		display: flex;
		flex-direction: column;
		justify-content: center;
		box-sizing: border-box;
	}
	.countdown p {
		margin: 0.25rem 0;
	}
	.evening {
		font-size: 1.3rem;
		font-weight: 700;
		color: var(--red);
	}
	.numbers {
		display: flex;
		justify-content: center;
		gap: 1.25rem;
		margin: 0;
		font-size: 1.1rem;
	}
	.numbers strong {
		display: block;
		font-size: 2rem;
		color: var(--red);
	}
	.group-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 1.5rem 0 0.75rem;
	}
	.group-row h2 {
		margin: 0;
	}
</style>
