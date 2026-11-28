<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { t } from '#lib/i18n/index.svelte.js';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import GroupName from '#lib/GroupName.svelte';
	import { countdown, nextPakjesavond } from '#lib/countdown.js';
	import { watchMyMemberships } from '#lib/groups.js';
	import type { Member } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	// Placeholder: the date will come from the active group's event (docs §11.4).
	const target = nextPakjesavond();
	let now = $state(new Date());
	const left = $derived(countdown(target, now));

	let memberships = $state<Member[] | null>(null);
	let error = $state('');

	$effect(() => {
		const uid = session.user?.uid;
		if (!uid) return;
		return watchMyMemberships(
			uid,
			(m) => (memberships = m),
			(e) => (error = e)
		);
	});

	onMount(() => {
		const timer = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>eSint</title></svelte:head>

<h1>{t('home.greeting', { name: session.name })}</h1>

<div class="card countdown">
	{#if left.passed}
		<p>{t('home.itsTheEvening')}</p>
	{:else}
		<p class="numbers">
			<span><strong>{left.days}</strong> {left.days === 1 ? t('home.day') : t('home.days')}</span>
			<span><strong>{left.hours}</strong> {t('home.hours')}</span>
			<span><strong>{left.minutes}</strong> {t('home.minutes')}</span>
		</p>
		<p class="info">{t('home.untilTheEvening')}</p>
	{/if}
</div>

<div class="title-row">
	<h2>{t('home.myGroups')}</h2>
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
{#if error}
	<p class="error">{error}</p>
{:else if memberships === null}
	<p class="info">{t('common.loading')}</p>
{:else if memberships.length === 0}
	<p class="card info">
		{t('home.noGroups')}
	</p>
{:else}
	<ul class="list">
		{#each memberships as m (m.groupId)}
			<li>
				<a class="card row" href={resolve('/groups/[gid]', { gid: m.groupId })}>
					<span><GroupName gid={m.groupId} /></span>
					<span aria-hidden="true">›</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	h1 {
		color: var(--red);
	}
	h2 {
		font-size: 1.1rem;
		margin: 0;
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 1.5rem 0 0.5rem;
	}
	.tools {
		display: flex;
		gap: 0.25rem;
	}
	.tools .icon-link {
		margin: 0;
	}
	.countdown {
		text-align: center;
	}
	.numbers {
		display: flex;
		justify-content: center;
		gap: 1.25rem;
		margin: 0;
		font-size: 1.1rem;
	}
	.numbers strong {
		display: block;
		font-size: 2rem;
		color: var(--red);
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
		justify-content: space-between;
		text-decoration: none;
		color: var(--text);
		font-weight: 600;
	}
</style>
