<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons';

	/**
	 * Round button with only an icon. `label` is read by screen readers and shown as tooltip.
	 * variant: primary (filled red), secondary (outlined), plain (no border, for row actions).
	 */
	let {
		icon,
		label,
		variant = 'plain',
		type = 'button',
		...rest
	}: {
		icon: IconName;
		label: string;
		variant?: 'primary' | 'secondary' | 'plain';
	} & HTMLButtonAttributes = $props();
</script>

<button {type} class="icon-button {variant}" aria-label={label} title={label} {...rest}>
	<Icon name={icon} />
</button>

<style>
	.icon-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.5rem;
		height: 2.5rem;
		min-height: 0;
		padding: 0;
		border-radius: 50%;
		flex-shrink: 0;
	}
	.secondary {
		background: var(--bg);
		color: var(--red);
		border: 1px solid var(--border);
	}
	.plain {
		background: transparent;
		color: var(--muted);
		border: none;
	}
	.plain:hover:not(:disabled) {
		color: var(--red);
		background: var(--border);
	}
</style>
