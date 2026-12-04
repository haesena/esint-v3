<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ForWhom from '#lib/ForWhom.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { ensureCurrentEvent } from '#lib/gifts.js';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import type { Gift, Group, Household, Member, Poem } from '#lib/model.js';
	import { watchOurPoems, watchSecretPoems } from '#lib/poems.js';
	import { watchSecretGifts } from '#lib/gifts.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null>(null);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let ours = $state<Poem[] | null>(null);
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

	let gifts = $state<Gift[]>([]);
	$effect(() => {
		if (!me || !eventId) return;
		return watchOurGifts(gid, eventId, me.householdId, (g) => (gifts = g));
	});
	const giftName = (id: string | null) => (id ? gifts.find((g) => g.id === id)?.name : undefined);

	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';

	// --- Word export of the poems marked "klaar" (ours and my secret ones), one per page ---
	const readyPoems = $derived(
		[...(ours ?? []), ...secretPoems]
			.filter((p) => p.status === 'ready' && p.text.trim())
			.map((p) => ({
				name: p.forWhom || householdName(p.recipientHouseholdId),
				poem: p
			}))
			.sort((a, b) => a.name.localeCompare(b.name))
	);
	let exporting = $state(false);
	async function exportWord() {
		if (readyPoems.length === 0) return;
		exporting = true;
		error = '';
		try {
			const { exportPoemsToWord, wordFileName } = await import('#lib/exportWord.js');
			await exportPoemsToWord(
				readyPoems.map(({ name, poem }) => ({
					title: poem.title,
					text: poem.text,
					heading: t('gifts.for', { name }),
					signature: t('poems.sint')
				})),
				wordFileName(`${t('poems.title')} ${group?.name ?? ''}`)
			);
		} catch (e) {
			console.error(e);
			error = t('poems.exportFailed');
		} finally {
			exporting = false;
		}
	}
	const memberName = (mid: string) => members.find((m) => m.id === mid)?.displayName ?? '';
	const when = (d: Date | null) =>
		d ? formatDate(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
</script>

<svelte:head><title>{t('poems.title')} · eSint</title></svelte:head>

<PageHeader {gid} title={t('poems.title')} subtitle={t('poems.privateHint')}>
	{#snippet actions()}
		{#if readyPoems.length > 0}
			<IconButton
				icon="download"
				label={t('poems.exportWord', { count: readyPoems.length })}
				disabled={exporting}
				aria-busy={exporting}
				onclick={exportWord}
			/>
		{/if}
		{#if me && eventId}
			<IconButton
				icon="plus"
				variant="primary"
				label={t('poems.new')}
				onclick={() => goto(resolve('/groups/[gid]/poems/[pid]', { gid, pid: 'new' }))}
			/>
		{/if}
	{/snippet}
</PageHeader>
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
						{#if p.title}<strong>{p.title}</strong>{/if}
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
						{#if p.title}<strong>{p.title}</strong>{/if}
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

<style>
	h2 {
		font-size: 1.1rem;
		margin: 1.5rem 0 0.5rem;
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
