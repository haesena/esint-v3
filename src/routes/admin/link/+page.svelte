<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import Avatar from '#lib/Avatar.svelte';
	import {
		linkPerson,
		loadGroupAccounts,
		loadLinkData,
		unlinkPerson,
		type LegacyPerson
	} from '#lib/admin.js';
	import type { Account } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	type AccountRow = Account & { email: string | null };

	let people = $state<LegacyPerson[]>([]);
	let accounts = $state<AccountRow[]>([]);
	let loading = $state(true);
	let error = $state('');
	let busy = $state<string | null>(null);
	let choice = $state<Record<string, string>>({});

	async function load() {
		loading = true;
		error = '';
		try {
			({ people, accounts } = await loadLinkData());
		} catch (e) {
			console.error(e);
			error = t('admin.linkLoadFailed');
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (session.isSuper) void load();
	});

	const linkedUids = $derived(new Set(people.map((p) => p.linkedUid).filter(Boolean)));
	const unlinked = $derived(people.filter((p) => !p.linkedUid));
	/** Linked in one group (e.g. with an invite link this year), not yet in their other groups. */
	const partly = $derived(people.filter((p) => p.linkedUid && p.members.some((m) => !m.uid)));
	const linked = $derived(people.filter((p) => p.linkedUid && p.members.every((m) => m.uid)));
	/** Accounts not used yet first; used ones can still be chosen (e.g. someone who joined with a
	 * group invite as a new member): linking checks that it doesn't clash in a group. */
	const accountChoices = $derived(
		[...accounts].sort((a, b) => Number(linkedUids.has(a.uid)) - Number(linkedUids.has(b.uid)))
	);
	const missingGroups = (p: LegacyPerson) =>
		p.members.flatMap((m, i) => (m.uid ? [] : [p.groupNames[i]]));
	const linkRest = (p: LegacyPerson) =>
		run(p.legacyUid, async () => {
			if (p.linkedUid) await linkPerson(p, p.linkedUid, await loadGroupAccounts());
		});
	const linkAllRest = () =>
		run('all', async () => {
			const groupAccounts = await loadGroupAccounts();
			for (const p of partly) if (p.linkedUid) await linkPerson(p, p.linkedUid, groupAccounts);
		});
	const accountLabel = (a: AccountRow | undefined) =>
		a ? `${a.displayName}${a.email ? ` (${a.email})` : ''}` : t('admin.unknownAccount');

	async function run(key: string, action: () => Promise<void>) {
		busy = key;
		error = '';
		try {
			await action();
			await load();
		} catch (e) {
			console.error(e);
			error = e instanceof Error ? e.message : t('authError.generic');
		} finally {
			busy = null;
		}
	}

	const link = (p: LegacyPerson) =>
		run(p.legacyUid, async () => {
			const uid = choice[p.legacyUid];
			if (!uid) throw new Error(t('admin.chooseAccountFirst'));
			await linkPerson(p, uid, await loadGroupAccounts());
		});
</script>

<svelte:head><title>{t('admin.linkMembers')} · eSint</title></svelte:head>

<PageHeader
	eyebrow={t('home.admin')}
	title={t('admin.linkMembers')}
	back={resolve('/admin')}
	backLabel={t('home.admin')}
/>

{#if !session.isSuper}
	<p class="card">
		{t('admin.superOnly')}
	</p>
{:else}
	<p class="info">
		{t('admin.linkExplain')}
	</p>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	{#if loading}
		<p class="info">{t('common.loading')}</p>
	{:else}
		{#if partly.length > 0}
			<div class="section-head">
				<h2>{t('admin.partlyLinked', { count: partly.length })}</h2>
				<IconButton
					variant="primary"
					icon="link"
					label={t('admin.linkAllRest')}
					disabled={busy !== null}
					aria-busy={busy === 'all'}
					onclick={linkAllRest}
				/>
			</div>
			<p class="info small">{t('admin.partlyExplain')}</p>
			<ul class="list">
				{#each partly as p (p.legacyUid)}
					<li class="card person">
						<Avatar name={p.displayName} photoUrl={p.photoUrl} />
						<div class="grow">
							<strong>{p.displayName}</strong>
							<p class="info small">
								→ {accountLabel(accounts.find((a) => a.uid === p.linkedUid))}
							</p>
							<p class="info small">
								{t('admin.missingIn', { groups: missingGroups(p).join(', ') })}
							</p>
						</div>
						<IconButton
							icon="link"
							label={t('admin.linkRest')}
							disabled={busy !== null}
							aria-busy={busy === p.legacyUid}
							onclick={() => linkRest(p)}
						/>
					</li>
				{/each}
			</ul>
		{/if}

		<h2>{t('admin.stillToLink', { count: unlinked.length })}</h2>
		{#if unlinked.length === 0}
			<p class="info">{t('admin.allLinked')}</p>
		{/if}
		<ul class="list">
			{#each unlinked as p (p.legacyUid)}
				<li class="card stack">
					<div class="person">
						<Avatar name={p.displayName} photoUrl={p.photoUrl} />
						<div>
							<strong>{p.displayName}</strong>
							<p class="info small">{p.groupNames.join(', ')}</p>
						</div>
					</div>
					<label>
						{t('admin.accountLabel')}
						<select bind:value={choice[p.legacyUid]}>
							<option value="">{t('admin.chooseAccount')}</option>
							{#each accountChoices as a (a.uid)}
								<option value={a.uid}>
									{accountLabel(a)}{linkedUids.has(a.uid) ? ` · ${t('admin.accountInUse')}` : ''}
								</option>
							{/each}
						</select>
					</label>
					<div>
						<IconButton
							variant="primary"
							icon="link"
							label={t('admin.link')}
							disabled={busy !== null || !choice[p.legacyUid]}
							aria-busy={busy === p.legacyUid}
							onclick={() => link(p)}
						/>
					</div>
				</li>
			{/each}
		</ul>
		{#if accounts.length === 0 && unlinked.length > 0}
			<p class="info small">
				{t('admin.noFreeAccounts')}
			</p>
		{/if}

		<h2>{t('admin.linkedCount', { count: linked.length })}</h2>
		<ul class="list">
			{#each linked as p (p.legacyUid)}
				<li class="card person">
					<Avatar name={p.displayName} photoUrl={p.photoUrl} />
					<div class="grow">
						<strong>{p.displayName}</strong>
						<p class="info small">→ {accountLabel(accounts.find((a) => a.uid === p.linkedUid))}</p>
					</div>
					<IconButton
						icon="link-off"
						label={t('admin.unlink')}
						disabled={busy !== null}
						onclick={() => run(p.legacyUid, () => unlinkPerson(p))}
					/>
				</li>
			{/each}
		</ul>
	{/if}
{/if}

<style>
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
	.person {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 1.5rem;
	}
	.section-head h2 {
		margin: 0;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	select {
		font: inherit;
		padding: 0.6rem;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: #fff;
	}
</style>
