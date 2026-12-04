<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import Avatar from '#lib/Avatar.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import MemberAvatars from '#lib/MemberAvatars.svelte';
	import LinkCard from '#lib/LinkCard.svelte';
	import ForWhom from '#lib/ForWhom.svelte';
	import ShareLink from '#lib/ShareLink.svelte';
	import WishForm from '#lib/WishForm.svelte';
	import { addWish, deleteWish, updateWish, type WishInput } from '#lib/wishes.js';
	import {
		createHouseholdInvite,
		householdErrorMessage,
		leaveHousehold,
		renameList
	} from '#lib/households.js';
	import { inviteUrl } from '#lib/membership.js';
	import { ensureCurrentEvent, takeWish, untakeWish, watchAllSecretGifts } from '#lib/gifts.js';
	import Icon from '#lib/Icon.svelte';
	import {
		watchClaims,
		watchEvent,
		watchEventGifts,
		watchGroup,
		watchOurGifts,
		watchHistory,
		wishesWithHistory,
		watchHouseholds,
		watchMembers,
		watchWishes
	} from '#lib/groups.js';
	import {
		type Gift,
		type Group,
		type Household,
		type Member,
		type Wish,
		type WishVersion
	} from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	const hid = $derived(page.params.hid ?? '');

	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let wishes = $state<Wish[] | null>(null);
	let taken = $state(new Set<string>());
	let error = $state('');
	let openHistory = $state<string | null>(null);
	let withHistory = $state(new Set<string>());
	let history = $state<WishVersion[]>([]);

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
	// SvelteKit reuses this page when navigating between lists: reset per-list state.
	$effect(() => {
		wishes = null;
		openHistory = null;
		return watchWishes(
			gid,
			hid,
			(w) => (wishes = w),
			(e) => (error = e)
		);
	});

	// Only offer "Eerdere versies" for wishes that were actually changed.
	// New/edited wishes carry historyCount; only migrated v2 wishes still need a count query.
	const wishIds = $derived(
		(wishes ?? [])
			.filter((w) => w.historyCount === undefined)
			.map((w) => w.id)
			.join(',')
	);
	$effect(() => {
		const ids = wishIds ? wishIds.split(',') : [];
		const list = { gid, hid };
		withHistory = new Set();
		if (ids.length === 0) return;
		let current = true;
		wishesWithHistory(list.gid, list.hid, ids)
			.then((set) => {
				if (current) withHistory = set;
			})
			.catch((e: unknown) => console.error('Could not count wish history', e));
		return () => {
			current = false;
		};
	});

	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	const household = $derived(households.find((h) => h.id === hid));
	const ours = $derived(me?.householdId === hid);
	const listMembers = $derived(
		(household?.memberIds ?? [])
			.map((id) => members.find((m) => m.id === id))
			.filter((m) => m !== undefined)
	);

	// This season's event: gifts and "taken" markers live there.
	let group = $state<Group | null>(null);
	$effect(() => watchGroup(gid, (g) => (group = g)));
	const eventId = $derived(group?.currentEventId ?? null);
	$effect(() => {
		// Creates the event on first use, and moves on to next year after pakjesavond.
		if (me) ensureCurrentEvent(gid).catch((e: unknown) => console.error('No current event', e));
	});

	// "Taken" markers are only loaded for other households (never for your own list).
	$effect(() => {
		taken = new Set();
		if (!me || ours || !eventId) return;
		return watchClaims(
			gid,
			eventId,
			hid,
			(t) => (taken = t),
			(e) => (error = e)
		);
	});

	// Which wishes on this list did *our* household take (so we can undo it)?
	let ourTaken = $state(new Set<string>());
	$effect(() => {
		ourTaken = new Set();
		if (!me || ours || !eventId) return;
		return watchOurGifts(gid, eventId, me.householdId, (gifts) => {
			ourTaken = new Set(
				gifts
					.filter((g) => g.recipientHouseholdId === hid && g.wishId)
					.map((g) => g.wishId as string)
			);
		});
	});

	// After the evening, once an admin revealed the gifts: what this list got, and from whom.
	let revealed = $state(false);
	$effect(() => {
		revealed = false;
		if (!eventId) return;
		return watchEvent(gid, eventId, (e) => (revealed = e?.giftsRevealed === true));
	});
	let allGifts = $state<Gift[]>([]);
	let allSecret = $state<Gift[]>([]);
	$effect(() => {
		allGifts = [];
		allSecret = [];
		if (!revealed || !eventId) return;
		const a = watchEventGifts(gid, eventId, (g) => (allGifts = g));
		const b = watchAllSecretGifts(gid, eventId, (g) => (allSecret = g));
		return () => {
			a();
			b();
		};
	});
	const received = $derived(
		[...allGifts, ...allSecret]
			.filter((g) => g.recipientHouseholdId === hid)
			.sort((a, b) => a.name.localeCompare(b.name))
	);
	const giverOf = (g: Gift) =>
		g.secret
			? (members.find((m) => m.id === g.givenBy)?.displayName ?? '')
			: (households.find((h) => h.id === g.buyerHouseholdId)?.name ?? '');
	const receivedFor = (wishId: string) => received.find((g) => g.wishId === wishId);

	let takeBusy = $state<string | null>(null);
	async function toggleTake(w: Wish) {
		if (!me || !eventId) return;
		takeBusy = w.id;
		editError = '';
		try {
			if (ourTaken.has(w.id)) await untakeWish(gid, eventId, w.id);
			else await takeWish(gid, eventId, hid, w, { householdId: me.householdId, memberId: me.id });
		} catch (e) {
			console.error(e);
			editError = t('gift.takeFailed');
		} finally {
			takeBusy = null;
		}
	}

	$effect(() => {
		if (!openHistory) return;
		return watchHistory(gid, hid, openHistory, (v) => (history = v));
	});

	const nameOf = (mid: string) => members.find((m) => m.id === mid)?.displayName ?? '';
	const date = (iso: string | null) =>
		iso
			? formatDate(new Date(iso), {
					day: 'numeric',
					month: 'short',
					year: 'numeric'
				})
			: '';

	// --- sharing this list (households) ---
	let shareBusy = $state<string | null>(null);
	let shareError = $state('');
	let inviteLink = $state<string | null>(null);

	async function inviteToList() {
		shareBusy = 'invite';
		shareError = '';
		try {
			inviteLink = inviteUrl(await createHouseholdInvite(gid));
		} catch (e) {
			console.error(e);
			shareError = householdErrorMessage(e);
		} finally {
			shareBusy = null;
		}
	}

	async function removeFromList(memberId: string) {
		const leaving = members.find((m) => m.id === memberId);
		if (!leaving || !me) return;
		const self = memberId === me.id;
		const question = self
			? t('household.confirmLeave')
			: t('household.confirmRemove', { name: leaving.displayName });
		if (!confirm(question)) return;
		shareBusy = memberId;
		shareError = '';
		try {
			const res = await leaveHousehold(
				gid,
				t('household.newListName', { name: leaving.displayName }),
				self ? undefined : memberId
			);
			if (self)
				await goto(resolve('/groups/[gid]/households/[hid]', { gid, hid: res.householdId }));
		} catch (e) {
			console.error(e);
			shareError = householdErrorMessage(e);
		} finally {
			shareBusy = null;
		}
	}

	// --- editing your own list ---
	let adding = $state(false);
	let editing = $state<string | null>(null);
	let editError = $state('');

	// --- rename the list ---
	let renaming = $state(false);
	let newListName = $state('');
	function startRename() {
		newListName = household?.listName ?? '';
		renaming = true;
	}
	async function saveListName(event: SubmitEvent) {
		event.preventDefault();
		if (!newListName.trim()) return;
		try {
			await renameList(gid, hid, newListName);
			renaming = false;
		} catch (e) {
			console.error(e);
			editError = t('common.saveFailed');
		}
	}

	async function saveNew(input: WishInput) {
		if (!me) return;
		await addWish(gid, hid, me.id, input);
		adding = false;
	}

	async function saveEdit(wid: string, input: WishInput) {
		await updateWish(gid, hid, wid, input);
		editing = null;
	}

	async function remove(w: Wish) {
		if (!confirm(t('wish.confirmDelete', { name: w.name }))) return;
		editError = '';
		try {
			await deleteWish(gid, hid, w.id);
		} catch (e) {
			console.error(e);
			editError = t('wish.deleteFailed');
		}
	}
</script>

<svelte:head><title>{household?.listName ?? t('list.title')} · eSint</title></svelte:head>

{#if household}
	{#if renaming}
		<form class="rename" onsubmit={saveListName}>
			<input required maxlength="100" aria-label={t('list.name')} bind:value={newListName} />
			<IconButton type="submit" variant="primary" icon="check" label={t('common.save')} />
			<IconButton
				variant="secondary"
				icon="x"
				label={t('common.cancel')}
				onclick={() => (renaming = false)}
			/>
		</form>
	{:else}
		<PageHeader
			{gid}
			title={household.listName}
			back={resolve('/groups/[gid]', { gid })}
			backLabel={t('group.title')}
		>
			{#snippet actions()}
				{#if ours && me}
					<IconButton icon="pencil" label={t('list.rename')} onclick={startRename} />
					{#if !adding}
						<IconButton
							icon="plus"
							variant="primary"
							label={t('wish.add')}
							onclick={() => (adding = true)}
						/>
					{/if}
				{/if}
			{/snippet}
		</PageHeader>
	{/if}
	<p class="who">
		<MemberAvatars members={listMembers} /> <span class="info">{household.name}</span>
	</p>
{/if}

{#if ours && me}
	{#if adding}
		<div class="card">
			<WishForm submitLabel={t('wish.add')} onsave={saveNew} oncancel={() => (adding = false)} />
		</div>
	{/if}
{/if}
{#if editError}<p class="error" role="alert">{editError}</p>{/if}

{#if error}
	<p class="error">{error}</p>
{:else if wishes === null}
	<p class="info">{t('common.loading')}</p>
{:else if wishes.length === 0}
	<p class="card info">{t('list.empty')}</p>
{:else}
	<ul class="list">
		{#each wishes as w (w.id)}
			<li class="card" class:taken={taken.has(w.id)}>
				{#if editing === w.id}
					<WishForm
						initial={{
							name: w.name,
							url: w.url ?? '',
							urlTitle: w.urlTitle ?? '',
							forWhom: w.forWhom ?? ''
						}}
						submitLabel={t('common.save')}
						onsave={(input: WishInput) => saveEdit(w.id, input)}
						oncancel={() => (editing = null)}
					/>
				{:else}
					<div class="wish">
						<div class="grow">
							<strong>{w.name}</strong>
							{#if w.forWhom}<ForWhom name={w.forWhom} />{/if}
							{#if receivedFor(w.id)}
								<p class="received-from">
									<Icon name="gift" size={14} />
									{t('gifts.receivedFrom', { name: giverOf(receivedFor(w.id)!) })}
								</p>
							{/if}
						</div>
						<div class="actions">
							{#if (w.historyCount ?? 0) > 0 || withHistory.has(w.id)}
								<IconButton
									icon="history"
									label={openHistory === w.id ? t('list.hideHistory') : t('list.showHistory')}
									aria-expanded={openHistory === w.id}
									onclick={() => (openHistory = openHistory === w.id ? null : w.id)}
								/>
							{/if}
							{#if ours}
								<IconButton icon="pencil" label={t('wish.edit')} onclick={() => (editing = w.id)} />
								<IconButton icon="trash" label={t('wish.delete')} onclick={() => remove(w)} />
							{:else if me && eventId && (!taken.has(w.id) || ourTaken.has(w.id))}
								<IconButton
									icon={ourTaken.has(w.id) ? 'gift-off' : 'gift'}
									variant={ourTaken.has(w.id) ? 'secondary' : 'primary'}
									label={ourTaken.has(w.id) ? t('gift.untake') : t('gift.take')}
									disabled={takeBusy !== null}
									aria-busy={takeBusy === w.id}
									onclick={() => toggleTake(w)}
								/>
							{/if}
						</div>
					</div>
					{#if w.url}
						<LinkCard url={w.url} title={w.urlTitle} preview={w.preview} />
					{/if}
					{#if listMembers.length > 1 && nameOf(w.createdBy)}
						<p class="info small">{t('list.addedBy', { name: nameOf(w.createdBy) })}</p>
					{/if}
					{#if openHistory === w.id}
						{#if history.length === 0}
							<p class="info small">{t('list.unchanged')}</p>
						{:else}
							<ul class="history">
								{#each history as v (v.id)}
									<li class="small">
										<span class="info">{t('list.until', { date: date(v.changedAt) })}</span>
										{v.name}
										{#if v.url}
											·
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
											<a href={v.url} target="_blank" rel="noopener noreferrer">
												{v.urlTitle || t('share.link')}
											</a>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				{/if}
			</li>
		{/each}
	</ul>
	{#if ours && !revealed}
		<p class="info small">
			{t('list.ownListHint')}
		</p>
	{/if}
{/if}

{#if revealed && received.length > 0}
	<h2>{t('gifts.received')}</h2>
	<ul class="list">
		{#each received as g (g.id)}
			<li class="card received">
				<Icon name="gift" />
				<div class="grow">
					<strong>{g.name}</strong>
					{#if g.forWhom}<ForWhom name={g.forWhom} />{/if}
					{#if giverOf(g)}
						<p class="info small">{t('gifts.from', { name: giverOf(g) })}</p>
					{/if}
				</div>
			</li>
		{/each}
	</ul>
{/if}

{#if ours && household}
	<h2>{t('household.shareTitle')}</h2>
	<div class="card stack">
		<p class="small">{t('household.shareExplain')}</p>
		<div>
			<IconButton
				icon="user-plus"
				variant="primary"
				label={t('household.inviteButton')}
				disabled={shareBusy !== null}
				aria-busy={shareBusy === 'invite'}
				onclick={inviteToList}
			/>
		</div>
		{#if inviteLink}
			<ShareLink
				url={inviteLink}
				title="eSint"
				text={t('household.shareText', { list: household.listName })}
			/>
		{/if}
	</div>
	{#if listMembers.length > 1}
		<ul class="list">
			{#each listMembers as m (m.id)}
				<li class="card member">
					<Avatar name={m.displayName} photoUrl={m.photoUrl} />
					<span class="grow">{m.displayName}</span>
					<IconButton
						icon={m.id === me?.id ? 'door-exit' : 'user-minus'}
						label={m.id === me?.id
							? t('household.leave')
							: `${t('household.remove')}: ${m.displayName}`}
						disabled={shareBusy !== null}
						aria-busy={shareBusy === m.id}
						onclick={() => removeFromList(m.id)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
	{#if shareError}<p class="error" role="alert">{shareError}</p>{/if}
{/if}

<style>
	.received-from {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		margin: 0.25rem 0 0;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--red);
	}
	.list > li.received {
		flex-direction: row;
		align-items: center;
		gap: 0.75rem;
	}
	.received .grow {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 1rem 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.list > li {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		word-break: break-word;
	}
	.rename {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0.75rem 0;
	}
	.rename input {
		flex: 1;
		min-width: 0;
		font-size: 1.2rem;
		font-weight: 700;
	}
	.wish {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
	}
	.wish .grow {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
	}
	.taken strong {
		text-decoration: line-through;
		color: var(--muted);
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	h2 {
		font-size: 1.1rem;
		margin-top: 1.5rem;
	}
	.member {
		flex-direction: row !important;
		align-items: center;
		gap: 0.75rem;
	}
	.member .grow {
		flex: 1;
	}
	.actions {
		display: flex;
		gap: 0.25rem;
		margin: -0.35rem -0.35rem 0 0;
	}
	.history {
		margin: 0;
		padding-left: 1rem;
	}
</style>
