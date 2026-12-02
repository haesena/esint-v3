<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import AdminGuard from '#lib/AdminGuard.svelte';
	import { formatDate, t } from '#lib/i18n/index.svelte.js';
	import { resolve } from '$app/paths';
	import { loadAiUsage, type AiUsage } from '#lib/admin.js';
	import { session } from '#lib/session.svelte.js';

	let rows = $state<AiUsage[] | null>(null);
	let error = $state('');

	$effect(() => {
		if (!session.isSuper) return;
		loadAiUsage()
			.then((r) => (rows = r))
			.catch((e: unknown) => {
				console.error(e);
				error = t('admin.loadFailed');
			});
	});

	const total = $derived(
		(rows ?? []).reduce((s, r) => ({ count: s.count + r.count, cost: s.cost + r.costUsd }), {
			count: 0,
			cost: 0
		})
	);
	const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
	const when = (d: Date | null) =>
		d ? formatDate(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
</script>

<svelte:head><title>{t('admin.ai')} · eSint</title></svelte:head>

<PageHeader
	eyebrow={t('home.admin')}
	title={t('admin.ai')}
	back={resolve('/admin')}
	backLabel={t('home.admin')}
/>

<AdminGuard>
	{#if error}<p class="error">{error}</p>{/if}
	{#if rows === null}
		<p class="info">{t('common.loading')}</p>
	{:else if rows.length === 0}
		<p class="card info">{t('admin.aiNone')}</p>
	{:else}
		<p class="summary">{t('admin.aiTotal', { count: total.count, cost: usd(total.cost) })}</p>
		<ul class="list">
			{#each rows as r (r.uid)}
				<li class="card">
					<div class="head">
						<strong>{r.displayName}</strong>
						<span class="count">{r.count}</span>
					</div>
					<p class="info small">
						{t('hints.rhymes')}: {r.rhymes} · {t('hints.nudge')}: {r.nudge} · {t('hints.start')}: {r.start}{#if r.smooth}
							· {t('hints.smooth')}: {r.smooth}{/if}{#if r.photo}
							· {t('archive.photo')}: {r.photo}{/if}
					</p>
					<p class="info small">
						{t('admin.aiTokens', {
							input: r.inputTokens.toLocaleString(),
							output: r.outputTokens.toLocaleString(),
							cost: usd(r.costUsd)
						})}
					</p>
					<p class="info small">{t('admin.aiLast', { date: when(r.lastAt) })}</p>
				</li>
			{/each}
		</ul>
	{/if}
	<p class="info small">{t('admin.aiExplain')}</p>
</AdminGuard>

<style>
	.summary {
		font-weight: 600;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.count {
		font-size: 1.4rem;
		font-weight: 700;
		color: var(--red);
	}
	.small {
		font-size: 0.85rem;
		margin: 0.15rem 0 0;
	}
</style>
