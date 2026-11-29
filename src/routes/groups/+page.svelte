<script lang="ts">
	import { resolve } from '$app/paths';
	import GroupName from '#lib/GroupName.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { activeGroup, makeActive } from '#lib/activeGroup.svelte.js';
	import { session } from '#lib/session.svelte.js';
	import PageHeader from '#lib/PageHeader.svelte';
	import { leaveInfo } from '#lib/groups.js';
	import { householdErrorMessage, leaveGroup } from '#lib/households.js';
	import type { Member } from '#lib/model.js';

	let busy = $state<string | null>(null);
	let error = $state('');

	async function activate(groupId: string) {
		busy = groupId;
		error = '';
		try {
			await makeActive(groupId);
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			busy = null;
		}
	}

	async function leave(m: Member) {
		error = '';
		busy = m.groupId;
		try {
			const info = await leaveInfo(m.groupId, m.householdId);
			const question = t(info.shared ? 'group.confirmLeaveShared' : 'group.confirmLeave', {
				group: info.name
			});
			if (!confirm(question)) return;
			await leaveGroup(m.groupId);
		} catch (e) {
			console.error(e);
			error = householdErrorMessage(e);
		} finally {
			busy = null;
		}
	}
</script>

<svelte:head><title>{t('nav.groups')} · eSint</title></svelte:head>

<PageHeader eyebrow="eSint" title={t('home.myGroups')}>
	{#snippet actions()}
		{#if session.isSuper}
			<a
				class="icon-link"
				href={resolve('/admin')}
				aria-label={t('home.admin')}
				title={t('home.admin')}
			>
				<Icon name="shield" />
			</a>
		{/if}
		<a
			class="icon-link"
			href={resolve('/groups/new')}
			aria-label={t('home.newGroup')}
			title={t('home.newGroup')}
		>
			<Icon name="plus" />
		</a>
	{/snippet}
</PageHeader>

{#if activeGroup.error}<p class="error">{activeGroup.error}</p>{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if activeGroup.memberships === null}
	<p class="info">{t('common.loading')}</p>
{:else if activeGroup.memberships.length === 0}
	<p class="card info">{t('home.noGroups')}</p>
{:else}
	<p class="info small">{t('groups.explain')}</p>
	<ul class="list">
		{#each activeGroup.memberships as m (m.groupId)}
			{@const isActive = m.groupId === activeGroup.groupId}
			<li class="card row" class:active={isActive}>
				<a class="grow" href={resolve('/groups/[gid]', { gid: m.groupId })}>
					<strong><GroupName gid={m.groupId} /></strong>
				</a>
				{#if isActive}
					<span
						class="active-star"
						role="img"
						aria-label={t('groups.active')}
						title={t('groups.active')}
					>
						<Icon name="star" />
					</span>
				{:else}
					<IconButton
						icon="star"
						label={t('groups.makeActive')}
						disabled={busy !== null}
						onclick={() => activate(m.groupId)}
					/>
				{/if}
				<IconButton
					icon="door-exit"
					label={t('group.leave')}
					disabled={busy !== null}
					aria-busy={busy === m.groupId}
					onclick={() => leave(m)}
				/>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.list {
		list-style: none;
		padding: 0;
		margin: 0.75rem 0 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.row.active {
		border-color: var(--red);
	}
	.grow {
		flex: 1;
		min-width: 0;
		color: var(--text);
		text-decoration: none;
	}
	.small {
		font-size: 0.85rem;
	}
	.active-star {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 50%;
		background: var(--red);
		color: #fff;
		flex-shrink: 0;
	}
</style>
