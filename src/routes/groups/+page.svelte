<script lang="ts">
	import { resolve } from '$app/paths';
	import GroupName from '#lib/GroupName.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { activeGroup, makeActive } from '#lib/activeGroup.svelte.js';
	import { session } from '#lib/session.svelte.js';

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
</script>

<svelte:head><title>{t('nav.groups')} · eSint</title></svelte:head>

<div class="title-row">
	<h1>{t('home.myGroups')}</h1>
	<span class="tools">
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
	</span>
</div>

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
			</li>
		{/each}
	</ul>
{/if}

<style>
	h1 {
		color: var(--red);
		margin: 0.25rem 0;
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}
	.tools {
		display: flex;
		gap: 0.25rem;
	}
	.tools .icon-link {
		margin: 0;
	}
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
