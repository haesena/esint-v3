<script lang="ts">
	import type { Snippet } from 'svelte';
	import { session } from './session.svelte';

	let { children }: { children: Snippet } = $props();
</script>

{#if session.isSuper}
	{@render children()}
{:else}
	<p class="card">
		Deze pagina is alleen voor de superadmin. Kreeg je net die rol? Meld je dan af en weer aan.
	</p>
{/if}
