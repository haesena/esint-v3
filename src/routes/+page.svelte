<script lang="ts">
	import { onMount } from 'svelte';
	import { countdown, nextPakjesavond } from '#lib/countdown.js';
	import { session } from '#lib/session.svelte.js';

	// Placeholder: the date will come from the active group's event (docs §11.4).
	const target = nextPakjesavond();
	let now = $state(new Date());
	const left = $derived(countdown(target, now));

	onMount(() => {
		const timer = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>eSint</title></svelte:head>

<h1>Dag {session.name}!</h1>

<div class="card countdown">
	{#if left.passed}
		<p>Het is pakjesavond!</p>
	{:else}
		<p class="numbers">
			<span><strong>{left.days}</strong> dagen</span>
			<span><strong>{left.hours}</strong> uur</span>
			<span><strong>{left.minutes}</strong> min</span>
		</p>
		<p class="info">tot pakjesavond</p>
	{/if}
</div>

<p class="info next">Groepen, lootjes en verlanglijstjes volgen binnenkort.</p>

<style>
	h1 {
		color: var(--red);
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
	.next {
		text-align: center;
		margin-top: 1.5rem;
	}
</style>
