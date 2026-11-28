<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		claimWithInvite,
		getInvite,
		isMemberOf,
		isUsable,
		joinWithInvite,
		type Invite
	} from '#lib/membership.js';
	import { me, session } from '#lib/session.svelte.js';

	const id = $derived(page.params.id ?? '');
	let invite = $state<Invite | null | undefined>(undefined);
	let alreadyMember = $state(false);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		const uid = session.user?.uid;
		if (!uid) return;
		invite = undefined;
		getInvite(id)
			.then(async (i) => {
				invite = i;
				if (i) alreadyMember = await isMemberOf(i.groupId, uid);
			})
			.catch((e: unknown) => {
				console.error(e);
				invite = null;
			});
	});

	async function accept() {
		const who = me();
		if (!who || !invite) return;
		busy = true;
		error = '';
		try {
			if (invite.memberId) await claimWithInvite(invite, who.uid);
			else await joinWithInvite(invite, who);
			await goto(resolve('/groups/[gid]', { gid: invite.groupId }));
		} catch (e) {
			console.error(e);
			error = invite.memberId ? t('invite.claimFailed') : t('invite.joinFailed');
			busy = false;
		}
	}
</script>

<svelte:head><title>{t('invite.title')} · eSint</title></svelte:head>

<h1>{t('invite.title')}</h1>

{#if invite === undefined}
	<p class="info">{t('common.loading')}</p>
{:else if invite === null}
	<p class="card">{t('invite.notFound')}</p>
{:else if alreadyMember}
	<div class="card stack">
		<p>{t('invite.alreadyMember', { group: invite.groupName })}</p>
		<a class="button" href={resolve('/groups/[gid]', { gid: invite.groupId })}>
			{t('invite.toGroup')}
		</a>
	</div>
{:else if !isUsable(invite)}
	<p class="card">
		{t(invite.revoked ? 'invite.revoked' : 'invite.expired', {
			group: invite.groupName,
			name: invite.createdByName
		})}
	</p>
{:else}
	<div class="card stack">
		{#if invite.memberId}
			<p>
				{t('invite.claimIntro', {
					name: invite.createdByName,
					group: invite.groupName,
					member: invite.memberName ?? ''
				})}
			</p>
			<p class="info small">
				{t('invite.claimExplain', { member: invite.memberName ?? '' })}
			</p>
			<button type="button" disabled={busy} onclick={accept}>
				{busy ? t('common.busy') : t('invite.iAm', { member: invite.memberName ?? '' })}
			</button>
		{:else}
			<p>{t('invite.joinIntro', { name: invite.createdByName, group: invite.groupName })}</p>
			<p class="info small">
				{t('invite.joinExplain', { name: session.name })}
			</p>
			<button type="button" disabled={busy} onclick={accept}>
				{busy ? t('common.busy') : t('invite.join')}
			</button>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</div>
{/if}

<style>
	h1 {
		color: var(--red);
	}
	.small {
		font-size: 0.85rem;
	}
	p {
		margin: 0;
	}
</style>
