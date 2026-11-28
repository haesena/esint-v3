<script lang="ts">
	import Icon from './Icon.svelte';
	import { t } from './i18n/index.svelte';

	/** Small label "for whom" on a wish or gift (a child, one of a couple). */
	let { name }: { name: string } = $props();
</script>

<span class="for-whom" title={t('wish.forWhomLabel', { name })}>
	<Icon name="user" size={14} />
	{name}
</span>

<style>
	.for-whom {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text);
		background: var(--border);
		border-radius: 999px;
		padding: 0.05rem 0.5rem;
		white-space: nowrap;
	}
</style>
