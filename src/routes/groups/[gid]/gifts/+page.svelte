<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import ForWhom from '#lib/ForWhom.svelte';
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		addManualGift,
		addSecretGift,
		ensureCurrentEvent,
		removeGift,
		removeSecretGift,
		updateManualGift,
		updateSecretGift,
		watchSecretGifts
	} from '#lib/gifts.js';
	import { watchGroup, watchHouseholds, watchMembers, watchOurGifts } from '#lib/groups.js';
	import type { Gift, Group, Household, Member } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';
	import { goto } from '$app/navigation';
	import { watchOurPoems, watchSecretPoems } from '#lib/poems.js';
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
	// Secret gifts and their poems: for someone in our own household, only visible to me.
	let secretGifts = $state<Gift[]>([]);
	let secretPoems = $state<Poem[]>([]);
	$effect(() => {
		const uid = session.user?.uid;
		if (!me || !eventId || !uid) return;
		const a = watchSecretGifts(gid, eventId, uid, (g) => (secretGifts = g));
		const b = watchSecretPoems(gid, eventId, uid, (p) => (secretPoems = p));
		return () => {
			a();
			b();
		};
	});
	/** Others in my household: they can get a secret gift from me. */
	const housemates = $derived(
		members.filter((m) => m.householdId === me?.householdId && m.id !== me?.id)
	);

	const poemFor = (g: Gift) => (g.secret ? secretPoems : poems).find((p) => p.giftId === g.id);
	function openPoem(g: Gift) {
		const poem = poemFor(g);
		const secret = g.secret ? '?secret=1' : '';
		if (poem) {
			const url = resolve('/groups/[gid]/poems/[pid]', { gid, pid: poem.id });
			// Resolved route plus a query string (secret poems).
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void goto(`${url}${secret}`);
			return;
		}
		const newPoem = resolve('/groups/[gid]/poems/[pid]', { gid, pid: 'new' });
		const gift = `gift=${encodeURIComponent(g.id)}`;
		// Resolved route plus a query string with the gift to start with.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${newPoem}?${gift}${g.secret ? '&secret=1' : ''}`);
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

	let formEl = $state<HTMLFormElement>();
	function startEdit(g: Gift) {
		// The form is below the list: bring it into view.
		setTimeout(() => formEl?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
		editingId = g.id;
		name = g.name;
		recipient = g.secret ? SECRET : g.recipientHouseholdId;
		forWhom = g.forWhom ?? '';
	}

	/** Recipient value for a secret gift: "secret:<memberId>", or "secret:" for someone else. */
	const SECRET = 'secret:';
	const isSecret = $derived(recipient.startsWith(SECRET));
	function recipientChanged() {
		const mate = housemates.find((m) => SECRET + m.id === recipient);
		if (mate && !forWhom.trim()) forWhom = mate.displayName;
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
			const uid = session.user?.uid;
			if (isSecret) {
				if (!forWhom.trim()) {
					formError = t('gift.secretNeedsName');
					return;
				}
				if (editingId) await updateSecretGift(gid, eventId, editingId, name, forWhom);
				else if (uid)
					await addSecretGift(
						gid,
						eventId,
						uid,
						{ householdId: me.householdId, memberId: me.id },
						name,
						forWhom
					);
			} else if (editingId)
				await updateManualGift(gid, eventId, editingId, name, recipient, forWhom);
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
		if (g.secret) {
			if (!confirm(t('gift.confirmDelete', { name: g.name }))) return;
			await removeSecretGift(gid, eventId, g.id).catch((e: unknown) => {
				console.error(e);
				error = t('wish.deleteFailed');
			});
			return;
		}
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

<PageHeader {gid} title={t('gifts.title')} subtitle={t('gifts.privateHint')} />

{#if error}<p class="error">{error}</p>{/if}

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
							variant={poemFor(g) ? 'secondary' : 'plain'}
							label={poemFor(g) ? t('poems.openForGift') : t('poems.writeForGift')}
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

{#if secretGifts.length > 0}
	<h2 class="secret-title"><Icon name="eye-off" size={18} /> {t('gift.secretSection')}</h2>
	<ul class="list">
		{#each secretGifts as g (g.id)}
			<li class="card row secret">
				<div class="grow">
					<strong>{g.name}</strong>
					{#if g.forWhom}<ForWhom name={g.forWhom} />{/if}
				</div>
				<div class="actions">
					<IconButton
						icon="feather"
						variant={poemFor(g) ? 'secondary' : 'plain'}
						label={poemFor(g) ? t('poems.openForGift') : t('poems.writeForGift')}
						onclick={() => openPoem(g)}
					/>
					<IconButton icon="pencil" label={t('wish.edit')} onclick={() => startEdit(g)} />
					<IconButton icon="trash" label={t('wish.delete')} onclick={() => remove(g)} />
				</div>
			</li>
		{/each}
	</ul>
{/if}

<form class="card stack add-form" onsubmit={save} bind:this={formEl}>
	<strong>{editingId ? t('gift.editManual') : t('gift.addManual')}</strong>
	<label>
		{t('gift.name')}
		<input required maxlength="200" bind:value={name} />
	</label>
	<label>
		{t('gift.for')}
		<select required bind:value={recipient} onchange={recipientChanged}>
			<option value="" disabled>{t('gift.chooseRecipient')}</option>
			{#if !editingId || !isSecret}
				{#each others as h (h.id)}
					<option value={h.id}>{h.name}</option>
				{/each}
			{/if}
			{#if !editingId || isSecret}
				<optgroup label={t('gift.secretGroup')}>
					{#each housemates as m (m.id)}
						<option value={SECRET + m.id}>{t('gift.secretFor', { name: m.displayName })}</option>
					{/each}
					<option value={SECRET}>{t('gift.secretOther')}</option>
				</optgroup>
			{/if}
		</select>
	</label>
	<label>
		{t('gift.forWhom')}
		<input maxlength="60" placeholder={t('wish.forWhomPlaceholder')} bind:value={forWhom} />
	</label>
	{#if isSecret}<p class="info small">{t('gift.secretExplain')}</p>{/if}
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

<style>
	.add-form {
		margin-top: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.25rem 0 0.5rem;
	}
	.secret-title {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.secret {
		border-style: dashed;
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
