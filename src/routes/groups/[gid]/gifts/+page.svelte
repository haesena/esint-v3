<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { addManualGift, ensureCurrentEvent, removeGift, updateManualGift } from '#lib/gifts.js';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import {
		ARCHIVE_EVENT_ID,
		type Gift,
		type Group,
		type Household,
		type Member
	} from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	const gid = $derived(page.params.gid ?? '');
	let group = $state<Group | null>(null);
	let members = $state<Member[]>([]);
	let households = $state<Household[]>([]);
	let gifts = $state<Gift[] | null>(null);
	let archive = $state<Gift[]>([]);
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
	$effect(() => {
		if (!me || !group?.legacy) return;
		return watchOurGifts(gid, ARCHIVE_EVENT_ID, me.householdId, (g) => (archive = g));
	});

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
	let editingId = $state<string | null>(null);
	let busy = $state(false);
	let formError = $state('');
	let showArchive = $state(false);

	function startEdit(g: Gift) {
		editingId = g.id;
		name = g.name;
		recipient = g.recipientHouseholdId;
	}

	function resetForm() {
		editingId = null;
		name = '';
		recipient = '';
		formError = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (!me || !eventId || !name.trim() || !recipient) return;
		busy = true;
		formError = '';
		try {
			if (editingId) await updateManualGift(gid, eventId, editingId, name, recipient);
			else
				await addManualGift(gid, eventId, name, recipient, {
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

<p><a href={resolve('/groups/[gid]', { gid })}>‹ {t('group.title')}</a></p>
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
	{#if formError}<p class="error" role="alert">{formError}</p>{/if}
	<div class="buttons">
		<button type="submit" disabled={busy || !eventId}>
			{busy ? t('common.saving') : editingId ? t('common.save') : t('gift.add')}
		</button>
		{#if editingId}
			<button type="button" class="secondary" onclick={resetForm}>{t('common.cancel')}</button>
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
						{#if g.manual}<span class="info small"> · {t('gifts.manual')}</span>{/if}
						{#if g.deletedByOwner}
							<p class="warn small">{t('gift.wishDeleted', { name: householdName(rid) })}</p>
						{/if}
					</div>
					<div class="actions">
						{#if g.manual}
							<button type="button" class="link" onclick={() => startEdit(g)}>
								{t('wish.edit')}
							</button>
						{/if}
						<button type="button" class="link" onclick={() => remove(g)}>{t('wish.delete')}</button>
					</div>
				</li>
			{/each}
		</ul>
	{/each}
{/if}

{#if archive.length > 0}
	<h2>
		<button type="button" class="link" onclick={() => (showArchive = !showArchive)}>
			{showArchive ? '▾' : '▸'}
			{t('gifts.archiveTitle', { count: archive.length })}
		</button>
	</h2>
	{#if showArchive}
		{#each byRecipient(archive) as [rid, list] (rid)}
			<h3>{t('gifts.for', { name: householdName(rid) })}</h3>
			<ul class="card plain">
				{#each list ?? [] as g (g.id)}
					<li>
						{g.name}
						{#if g.manual}<span class="info small"> ({t('gifts.manual')})</span>{/if}
						{#if g.deletedByOwner}<span class="info small"> ({t('gifts.deleted')})</span>{/if}
					</li>
				{/each}
			</ul>
		{/each}
	{/if}
{/if}

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1rem;
		margin: 1.25rem 0 0.5rem;
	}
	h3 {
		font-size: 0.95rem;
		margin: 1rem 0 0.4rem;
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
		gap: 0.75rem;
	}
	.small {
		font-size: 0.85rem;
	}
	.warn {
		color: var(--red-dark);
		margin: 0.2rem 0 0;
	}
	.plain {
		margin: 0;
		padding-left: 2rem;
	}
	.buttons {
		display: flex;
		gap: 0.5rem;
	}
	.buttons button {
		flex: 1;
	}
	button.link {
		all: unset;
		cursor: pointer;
		color: var(--red);
		text-decoration: underline;
		font-size: 0.9rem;
	}
	h2 button.link {
		font-size: 1rem;
		font-weight: 700;
		color: var(--text);
		text-decoration: none;
	}
</style>
