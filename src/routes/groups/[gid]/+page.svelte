<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import MemberAvatars from '#lib/MemberAvatars.svelte';
	import { watchEvent, watchGroup, watchHouseholds, watchMembers } from '#lib/groups.js';
	import type { Group, Household, Member, SintEvent } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';
	import { activeGroup, makeActive } from '#lib/activeGroup.svelte.js';
	import { householdErrorMessage, leaveGroup } from '#lib/households.js';
	import { goto } from '$app/navigation';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null | undefined>(undefined);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let error = $state('');

	$effect(() =>
		watchGroup(
			gid,
			(g) => (group = g),
			(e) => (error = e)
		)
	);
	$effect(() =>
		watchMembers(
			gid,
			(m) => (members = m),
			(e) => (error = e)
		)
	);
	$effect(() =>
		watchHouseholds(
			gid,
			(h) => (households = h),
			(e) => (error = e)
		)
	);

	const me = $derived(members.find((m) => m.uid === session.user?.uid));

	// --- leave the group ---
	let leaving = $state(false);
	let leaveError = $state('');
	async function leave() {
		if (!group || !me) return;
		const shared = (households.find((h) => h.id === me.householdId)?.memberIds.length ?? 1) > 1;
		const question = t(shared ? 'group.confirmLeaveShared' : 'group.confirmLeave', {
			group: group.name
		});
		if (!confirm(question)) return;
		leaving = true;
		leaveError = '';
		try {
			await leaveGroup(gid);
			await goto(resolve('/'));
		} catch (e) {
			console.error(e);
			leaveError = householdErrorMessage(e);
			leaving = false;
		}
	}

	let sintEvent = $state<SintEvent | null>(null);
	$effect(() => {
		const eventId = group?.currentEventId;
		sintEvent = null;
		if (!eventId) return;
		return watchEvent(gid, eventId, (e) => (sintEvent = e));
	});
	const eventDate = $derived(
		sintEvent?.celebrationAt
			? formatDate(sintEvent.celebrationAt, {
					weekday: 'long',
					day: 'numeric',
					month: 'long',
					year: 'numeric',
					hour: '2-digit',
					minute: '2-digit'
				})
			: null
	);

	// Active group (start page and bottom navigation): chosen explicitly.
	const isActive = $derived(activeGroup.groupId === gid);
	let activating = $state(false);
	async function activate() {
		activating = true;
		try {
			await makeActive(gid);
		} catch (e) {
			console.error(e);
		} finally {
			activating = false;
		}
	}
	const membersOf = (h: Household) =>
		h.memberIds.map((id) => members.find((m) => m.id === id)).filter((m) => m !== undefined);
	// Own household first, then alphabetical.
	const sorted = $derived(
		[...households].sort(
			(a, b) =>
				Number(b.id === me?.householdId) - Number(a.id === me?.householdId) ||
				a.name.localeCompare(b.name)
		)
	);
</script>

<svelte:head><title>{group?.name ?? t('group.title')} · eSint</title></svelte:head>

<p>
	<a class="icon-link" href={resolve('/')} aria-label={t('nav.start')} title={t('nav.start')}>
		<Icon name="arrow-left" />
	</a>
</p>

{#if error}
	<p class="error">{error}</p>
{:else if group === undefined}
	<p class="info">{t('common.loading')}</p>
{:else if group === null}
	<p class="card">{t('group.notFound')}</p>
{:else}
	<div class="title-row">
		<h1>{group.name}</h1>
		{#if me?.role === 'admin'}
			<a
				class="icon-link"
				href={resolve('/groups/[gid]/manage', { gid })}
				aria-label={t('group.manageLink')}
				title={t('group.manageLink')}
			>
				<Icon name="settings" />
			</a>
		{/if}
	</div>
	{#if group.description}<p class="info">{group.description}</p>{/if}
	{#if me}
		<p class="active-row">
			{#if isActive}
				<span class="badge-active">{t('groups.active')}</span>
			{:else}
				<button
					type="button"
					class="secondary small-button"
					disabled={activating}
					onclick={activate}
				>
					{t('groups.makeActive')}
				</button>
			{/if}
		</p>
	{/if}
	{#if eventDate}<p class="when">{t('event.on', { date: eventDate })}</p>{/if}

	<h2>{t('group.wishlists')}</h2>
	<ul class="list">
		{#each sorted as h (h.id)}
			<li>
				<a class="card row" href={resolve('/groups/[gid]/households/[hid]', { gid, hid: h.id })}>
					<MemberAvatars members={membersOf(h)} />
					<span class="grow">
						<strong>{h.listName}</strong>
						<span class="info small">
							{h.id === me?.householdId ? t('group.yourList') : h.name}
						</span>
					</span>
					<span aria-hidden="true">›</span>
				</a>
			</li>
		{/each}
	</ul>

	{#if me}
		<p class="buttons-row">
			<a class="button secondary with-icon" href={resolve('/groups/[gid]/gifts', { gid })}>
				<Icon name="gift" />
				{t('group.archiveGifts')}
			</a>
			<a class="button secondary with-icon" href={resolve('/groups/[gid]/poems', { gid })}>
				<Icon name="feather" />
				{t('poems.title')}
			</a>
		</p>

		<p class="leave">
			<button type="button" class="secondary with-icon" disabled={leaving} onclick={leave}>
				<Icon name="door-exit" />
				{t('group.leave')}
			</button>
		</p>
		{#if leaveError}<p class="error" role="alert">{leaveError}</p>{/if}
	{/if}
{/if}

<style>
	h1 {
		color: var(--red);
		margin: 0.25rem 0;
	}
	.buttons-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.leave {
		margin-top: 2rem;
	}
	.active-row {
		margin: 0.25rem 0;
	}
	.badge-active {
		font-size: 0.75rem;
		font-weight: 700;
		color: #fff;
		background: var(--red);
		border-radius: 999px;
		padding: 0.15rem 0.6rem;
	}
	.small-button {
		padding: 0.4rem 0.8rem;
		font-size: 0.85rem;
	}
	.when {
		margin: 0.25rem 0;
		font-weight: 600;
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}
	h2 {
		font-size: 1.1rem;
		margin-top: 1.5rem;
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
		gap: 0.75rem;
		text-decoration: none;
		color: var(--text);
	}
	.grow {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.small {
		font-size: 0.85rem;
	}
</style>
