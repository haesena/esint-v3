<script lang="ts">
	import { t } from './i18n/index.svelte';
	import type { Snippet } from 'svelte';
	import { session } from './session.svelte';

	let { children }: { children: Snippet } = $props();
</script>

{#if session.isSuper}
	{@render children()}
{:else}
	<p class="card">
		{t('admin.superOnly')}
	</p>
{/if}
