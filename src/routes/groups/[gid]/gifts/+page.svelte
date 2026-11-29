<script lang="ts">
	import IconButton from '#lib/IconButton.svelte';
	import ForWhom from '#lib/ForWhom.svelte';
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { addManualGift, ensureCurrentEvent, removeGift, updateManualGift } from '#lib/gifts.js';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import type { Gift, Group, Household, Member } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';
	import { goto } from '$app/navigation';
	import { watchOurPoems } from '#lib/poems.js';
	import type { Poem } from '#lib/model.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null>(null);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let gifts = $state<Gift[] | null>(null);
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
	const eventId = $derived(group?.currentEventId ?? null);
	$effect(() => {
		if (me) ensureCurrentEvent(gid).catch((e: unknown) => console.error('No current event', e));
	});
	$effect(() => {
		if (!me || !eventId) return;
		return watchOurGifts(
			gid,
			eventId,
			me.householdId,
			(g) => (gifts = g),
			(e) => (error = e)
		);
	});

	// Poem icon per gift: open its poem, or start one for this gift.
	let poems = $state<Poem[]>([]);
	$effect(() => {
		if (!me || !eventId) return;
		return watchOurPoems(gid, eventId, me.householdId, (p) => (poems = p));
	});
	const poemFor = (giftId: string) => poems.find((p) => p.giftId === giftId);
	function openPoem(g: Gift) {
		const poem = poemFor(g.id);
		if (poem) {
			void goto(resolve('/groups/[gid]/poems/[pid]', { gid, pid: poem.id }));
			return;
		}
		const newPoem = resolve('/groups/[gid]/poems/[pid]', { gid, pid: 'new' });
		// Resolved route plus a query string with the gift to start with.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${newPoem}?gift=${encodeURIComponent(g.id)}`);
	}

	const others = $derived(
		households.filter((h) => h.id !== me?.householdId).sort((a, b) => a.name.localeCompare(b.name))
	);
	const householdName = (hid: string) => households.find((h) => h.id === hid)?.name ?? '?';
	const byRecipient = (list: Gift[]) =>
		Object.entries(Object.groupBy(list, (g) => g.recipientHouseholdId)).sort(([a], [b]) =>
			householdName(a).localeCompare(householdName(b))
		);

	// --- add / edit gifts added by hand ---
	let name = $state('');
	let recipient = $state('');
	let forWhom = $state('');
	let editingId = $state<string | null>(null);
	let busy = $state(false);
	let formError = $state('');

	function startEdit(g: Gift) {
		editingId = g.id;
		name = g.name;
		recipient = g.recipientHouseholdId;
		forWhom = g.forWhom ?? '';
	}

	function resetForm() {
		editingId = null;
		name = '';
		recipient = '';
		forWhom = '';
		formError = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (!me || !eventId || !name.trim() || !recipient) return;
		busy = true;
		formError = '';
		try {
			if (editingId) await updateManualGift(gid, eventId, editingId, name, recipient, forWhom);
			else
				await addManualGift(gid, eventId, name, recipient, forWhom, {
					householdId: me.householdId,
					memberId: me.id
				});
			resetForm();
		} catch (e) {
			console.error(e);
			formError = t('common.saveFailed');
		} finally {
			busy = false;
		}
	}

	async function remove(g: Gift) {
		if (!eventId) return;
		const question = g.wishId
			? t('gift.confirmUntake', { name: g.name })
			: t('gift.confirmDelete', { name: g.name });
		if (!confirm(question)) return;
		try {
			await removeGift(gid, eventId, g);
		} catch (e) {
			console.error(e);
			error = t('wish.deleteFailed');
		}
	}
</script>

<svelte:head><title>{t('gifts.title')} · eSint</title></svelte:head>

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
<h1>{t('gifts.title')}</h1>
<p class="info">{t('gifts.privateHint')}</p>

{#if error}<p class="error">{error}</p>{/if}

<form class="card stack" onsubmit={save}>
	<strong>{editingId ? t('gift.editManual') : t('gift.addManual')}</strong>
	<label>
		{t('gift.name')}
		<input required maxlength="200" bind:value={name} />
	</label>
	<label>
		{t('gift.for')}
		<select required bind:value={recipient}>
			<option value="" disabled>{t('gift.chooseRecipient')}</option>
			{#each others as h (h.id)}
				<option value={h.id}>{h.name}</option>
			{/each}
		</select>
	</label>
	<label>
		{t('gift.forWhom')}
		<input maxlength="60" placeholder={t('wish.forWhomPlaceholder')} bind:value={forWhom} />
	</label>
	{#if formError}<p class="error" role="alert">{formError}</p>{/if}
	<div class="buttons">
		<IconButton
			type="submit"
			variant="primary"
			icon={editingId ? 'check' : 'plus'}
			label={editingId ? t('common.save') : t('gift.add')}
			disabled={busy || !eventId}
			aria-busy={busy}
		/>
		{#if editingId}
			<IconButton variant="secondary" icon="x" label={t('common.cancel')} onclick={resetForm} />
		{/if}
	</div>
</form>

{#if gifts === null}
	<p class="info">{t('common.loading')}</p>
{:else if gifts.length === 0}
	<p class="card info">{t('gift.none')}</p>
{:else}
	{#each byRecipient(gifts) as [rid, list] (rid)}
		<h2>{t('gifts.for', { name: householdName(rid) })}</h2>
		<ul class="list">
			{#each list ?? [] as g (g.id)}
				<li class="card row">
					<div class="grow">
						<strong>{g.name}</strong>
						{#if g.forWhom}<ForWhom name={g.forWhom} />{/if}
						{#if g.manual}<span class="info small"> · {t('gifts.manual')}</span>{/if}
						{#if g.deletedByOwner}
							<p class="warn small">{t('gift.wishDeleted', { name: householdName(rid) })}</p>
						{/if}
					</div>
					<div class="actions">
						<IconButton
							icon="feather"
							variant={poemFor(g.id) ? 'secondary' : 'plain'}
							label={poemFor(g.id) ? t('poems.openForGift') : t('poems.writeForGift')}
							onclick={() => openPoem(g)}
						/>
						{#if g.manual}
							<IconButton icon="pencil" label={t('wish.edit')} onclick={() => startEdit(g)} />
						{/if}
						<IconButton icon="trash" label={t('wish.delete')} onclick={() => remove(g)} />
					</div>
				</li>
			{/each}
		</ul>
	{/each}
{/if}

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1rem;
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
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.grow {
		flex: 1;
		min-width: 0;
		word-break: break-word;
	}
	.actions {
		display: flex;
		gap: 0.25rem;
	}
	.small {
		font-size: 0.85rem;
	}
	.warn {
		color: var(--red-dark);
		margin: 0.2rem 0 0;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
