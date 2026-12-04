<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import Icon from '#lib/Icon.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/Avatar.svelte';
	import ShareLink from '#lib/ShareLink.svelte';
	import {
		setCelebration,
		setArchivists,
		setGiftsRevealed,
		watchEvent,
		watchGroup,
		watchMembers
	} from '#lib/groups.js';
	import { archiveEventPoems } from '#lib/archive.js';
	import { ensureCurrentEvent } from '#lib/gifts.js';
	import { defaultPakjesavond, fromLocalInput, toLocalInput } from '#lib/countdown.js';
	import {
		INVITE_DAYS,
		createInvite,
		inviteUrl,
		revokeInvite,
		updateGroup,
		watchInvites,
		type Invite
	} from '#lib/membership.js';
	import type { Group, Member, SintEvent } from '#lib/model.js';
	import { me, session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null | undefined>(undefined);
	let members = $state<Member[]>([]);
	let invites = $state<Invite[]>([]);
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

	const myMember = $derived(members.find((m) => m.uid === session.user?.uid));
	const isAdmin = $derived(myMember?.role === 'admin');
	$effect(() => {
		if (!isAdmin) return;
		return watchInvites(
			gid,
			(i) => (invites = i),
			(e) => (error = e)
		);
	});

	// --- date of pakjesavond ---
	const eventId = $derived(group?.currentEventId ?? null);
	let sintEvent = $state<SintEvent | null>(null);
	let when = $state('');
	let whenEdited = false;
	let dateBusy = $state(false);
	let dateSaved = $state(false);

	$effect(() => {
		if (isAdmin && group && !eventId) {
			ensureCurrentEvent(gid).catch((e: unknown) => console.error('No current event', e));
		}
	});
	$effect(() => {
		if (!eventId) return;
		return watchEvent(
			gid,
			eventId,
			(e) => (sintEvent = e),
			(e) => (error = e)
		);
	});
	$effect(() => {
		if (sintEvent && !whenEdited) {
			when = toLocalInput(sintEvent.celebrationAt ?? defaultPakjesavond());
		}
	});

	async function saveDate(at: Date | null) {
		if (!eventId) return;
		dateBusy = true;
		dateSaved = false;
		error = '';
		try {
			await setCelebration(gid, eventId, at);
			whenEdited = false;
			dateSaved = true;
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			dateBusy = false;
		}
	}

	// --- poem archive ---
	let archiveBusy = $state(false);
	let archiveMessage = $state('');
	async function archiveNow(undo: boolean) {
		if (!confirm(undo ? t('archive.confirmUndo') : t('archive.confirmArchive'))) return;
		archiveBusy = true;
		error = '';
		archiveMessage = '';
		try {
			const r = await archiveEventPoems(gid, undo);
			if (!undo) archiveMessage = t('archive.archived', { count: r.archived });
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			archiveBusy = false;
		}
	}

	/** Linked members who are not admins: the admin chooses who may type in old poems. */
	const candidates = $derived(
		members
			.filter((m) => m.uid && m.role !== 'admin')
			.sort((a, b) => a.displayName.localeCompare(b.displayName))
	);
	// --- after the evening: who gave what, for everyone ---
	let revealBusy = $state(false);
	async function toggleGifts(input: HTMLInputElement) {
		const on = input.checked;
		if (!eventId) return;
		if (on && !confirm(t('gifts.confirmReveal'))) {
			input.checked = false;
			return;
		}
		revealBusy = true;
		error = '';
		try {
			await setGiftsRevealed(gid, eventId, on);
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			revealBusy = false;
		}
	}

	async function toggleArchivist(mid: string, on: boolean) {
		const before = group?.archivists ?? [];
		const next = on ? [...before.filter((x) => x !== mid), mid] : before.filter((x) => x !== mid);
		try {
			await setArchivists(gid, next);
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		}
	}

	function submitDate(event: SubmitEvent) {
		event.preventDefault();
		const at = fromLocalInput(when);
		if (at) void saveDate(at);
	}

	// --- group details ---
	let name = $state('');
	let description = $state('');
	let edited = false;
	$effect(() => {
		if (group && !edited) {
			name = group.name;
			description = group.description;
		}
	});
	let saving = $state(false);
	let saved = $state(false);
	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		saved = false;
		try {
			await updateGroup(gid, name, description);
			edited = false;
			saved = true;
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			saving = false;
		}
	}

	// --- invites ---
	let busy = $state<string | null>(null);
	let fresh = $state<{ url: string; forName: string | null } | null>(null);
	async function makeInvite(member: Member | null) {
		const who = me();
		if (!who || !group) return;
		busy = member?.id ?? 'group';
		error = '';
		try {
			const id = await createInvite(gid, group.name, who, member);
			fresh = { url: inviteUrl(id), forName: member?.displayName ?? null };
		} catch (e) {
			console.error(e);
			error = t('manage.linkFailed');
		} finally {
			busy = null;
		}
	}

	// Personal links whose member has been claimed can't be used any more: don't list them.
	const activeInvites = $derived(
		invites.filter(
			(i) =>
				i.type !== 'household' && (!i.memberId || !members.find((m) => m.id === i.memberId)?.uid)
		)
	);
	const unlinked = $derived(
		members.filter((m) => !m.uid).sort((a, b) => a.displayName.localeCompare(b.displayName))
	);
	const date = (d: Date) => formatDate(d, { day: 'numeric', month: 'long' });
	const shareText = $derived(
		fresh?.forName
			? t('manage.shareClaim', { group: group?.name ?? '', member: fresh.forName })
			: t('manage.shareJoin', { group: group?.name ?? '' })
	);
</script>

<svelte:head><title>{t('manage.title')} · eSint</title></svelte:head>

<PageHeader
	{gid}
	title={t('manage.title')}
	back={resolve('/groups/[gid]', { gid })}
	backLabel={t('group.wishlists')}
/>

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if group === undefined || (group && !myMember)}
	<p class="info">{t('common.loading')}</p>
{:else if group === null}
	<p class="card">{t('group.notFound')}</p>
{:else if !isAdmin}
	<p class="card">{t('manage.adminsOnly')}</p>
{:else}
	<section class="card block">
		<h2><Icon name="calendar" /> {t('event.title')}</h2>
		<form class="stack" onsubmit={submitDate}>
			<p class="small">
				{sintEvent && !sintEvent.celebrationAt ? t('event.noDate') + ' ' : ''}{t('event.explain')}
			</p>
			<label>
				{t('event.dateLabel')}
				<input
					type="datetime-local"
					required
					bind:value={when}
					oninput={() => {
						whenEdited = true;
						dateSaved = false;
					}}
				/>
			</label>
			<div class="buttons">
				{#if sintEvent?.celebrationAt}
					<IconButton
						variant="secondary"
						icon="trash"
						label={t('event.clear')}
						disabled={dateBusy}
						onclick={() => saveDate(null)}
					/>
				{/if}
				<IconButton
					type="submit"
					variant="primary"
					icon="check"
					label={t('common.save')}
					disabled={dateBusy || !eventId}
					aria-busy={dateBusy}
				/>
			</div>
			{#if dateSaved}<p class="info small" role="status">{t('common.saved')}</p>{/if}
		</form>
	</section>

	<section class="card block">
		<h2><Icon name="archive" /> {t('archive.manageTitle')}</h2>
		<h3>{t('archive.thisYear')}</h3>
		<p class="small">{t('archive.thisYearExplain')}</p>
		{#if sintEvent?.archivedAt}
			<p class="small info">{t('archive.archivedAt', { date: date(sintEvent.archivedAt) })}</p>
		{/if}
		<div class="archive-buttons">
			<IconButton
				variant="primary"
				icon="archive"
				label={t('archive.archiveNow')}
				disabled={archiveBusy || !eventId}
				aria-busy={archiveBusy}
				onclick={() => archiveNow(false)}
			/>
			{#if sintEvent?.archivedAt}
				<IconButton
					variant="secondary"
					icon="history"
					label={t('archive.undo')}
					disabled={archiveBusy}
					onclick={() => archiveNow(true)}
				/>
			{/if}
			<a
				class="icon-link"
				href={resolve('/archive')}
				aria-label={t('archive.open')}
				title={t('archive.open')}
			>
				<Icon name="book" />
			</a>
		</div>
		{#if archiveMessage}<p class="small info" role="status">{archiveMessage}</p>{/if}

		<h3>{t('gifts.revealTitle')}</h3>
		<p class="small">{t('gifts.revealExplain')}</p>
		<label class="reveal">
			<input
				type="checkbox"
				role="switch"
				class="toggle"
				checked={sintEvent?.giftsRevealed ?? false}
				disabled={revealBusy || !sintEvent}
				onchange={(e) => toggleGifts(e.currentTarget)}
			/>
			{t('gifts.reveal')}
		</label>

		<h3>{t('archive.archivists')}</h3>
		<p class="small info">{t('archive.archivistsExplain')}</p>
		<ul class="list">
			{#each candidates as m (m.id)}
				<li class="row">
					<Avatar name={m.displayName} photoUrl={m.photoUrl} />
					<span class="grow">{m.displayName}</span>
					<input
						type="checkbox"
						role="switch"
						class="toggle"
						aria-label={m.displayName}
						checked={(group?.archivists ?? []).includes(m.id)}
						onchange={(e) => toggleArchivist(m.id, e.currentTarget.checked)}
					/>
				</li>
			{/each}
		</ul>
	</section>

	<section class="card block">
		<h2><Icon name="user-plus" /> {t('manage.invite')}</h2>
		<div class="stack">
			<p class="small">
				{t('manage.inviteExplain', { days: INVITE_DAYS })}
			</p>
			<div>
				<IconButton
					variant="primary"
					icon="link"
					label={t('manage.newLink')}
					disabled={busy !== null}
					aria-busy={busy === 'group'}
					onclick={() => makeInvite(null)}
				/>
			</div>
			{#if fresh}
				<p class="small">
					{fresh.forName
						? t('manage.personalLinkFor', { member: fresh.forName })
						: t('manage.inviteLink')}
				</p>
				<ShareLink url={fresh.url} title="eSint" text={shareText} />
			{/if}
		</div>

		{#if unlinked.length > 0}
			<h3>{t('manage.unlinked', { count: unlinked.length })}</h3>
			<p class="info small">
				{t('manage.unlinkedExplain')}
			</p>
			<ul class="list">
				{#each unlinked as m (m.id)}
					<li class="row">
						<Avatar name={m.displayName} photoUrl={m.photoUrl} />
						<span class="grow">{m.displayName}</span>
						<IconButton
							variant="secondary"
							icon="link"
							label={`${t('manage.personalLink')}: ${m.displayName}`}
							disabled={busy !== null}
							aria-busy={busy === m.id}
							onclick={() => makeInvite(m)}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="card block">
		<h2><Icon name="link" /> {t('manage.activeLinks', { count: activeInvites.length })}</h2>
		{#if activeInvites.length === 0}
			<p class="info">{t('common.none')}</p>
		{/if}
		<ul class="list">
			{#each activeInvites as i (i.id)}
				<li class="row">
					<div class="grow">
						<strong>
							{i.memberName
								? t('manage.linkForMember', { member: i.memberName })
								: t('manage.linkForAnyone')}
						</strong>
						<p class="info small">
							{t('manage.validUntil', { date: date(i.expiresAt), name: i.createdByName })}
						</p>
					</div>
					<IconButton
						icon="link-off"
						label={t('manage.revoke')}
						onclick={() => revokeInvite(i.id)}
					/>
				</li>
			{/each}
		</ul>
	</section>

	<section class="card block">
		<h2><Icon name="settings" /> {t('group.title')}</h2>
		<form class="stack" onsubmit={save}>
			<label>
				{t('group.name')}
				<input required maxlength="60" bind:value={name} oninput={() => (edited = true)} />
			</label>
			<label>
				{t('group.description')}
				<input maxlength="500" bind:value={description} oninput={() => (edited = true)} />
			</label>
			<div class="buttons">
				<IconButton
					type="submit"
					variant="primary"
					icon="check"
					label={t('common.save')}
					disabled={saving}
					aria-busy={saving}
				/>
			</div>
			{#if saved}<p class="info small" role="status">{t('common.saved')}</p>{/if}
		</form>
	</section>
{/if}

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.block h2 {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 1.1rem;
		margin: 0;
		color: var(--red);
	}
	h3 {
		font-size: 0.95rem;
		margin: 0.5rem 0 0;
	}
	.list li + li {
		border-top: 1px solid var(--border, #eee);
		padding-top: 0.5rem;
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
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	p {
		margin: 0;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	.archive-buttons {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.archive-buttons .icon-link {
		margin: 0;
	}
	.reveal {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.6rem;
		font-weight: 600;
	}
	.toggle {
		width: 1.4rem;
		height: 1.4rem;
		accent-color: var(--red);
		flex-shrink: 0;
	}
</style>
