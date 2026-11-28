<script lang="ts">
	import { onMount } from 'svelte';
	import { countdown, nextPakjesavond } from '#lib/countdown.js';

	const target = nextPakjesavond();
	let now = $state(new Date());
	const left = $derived(countdown(target, now));

	onMount(() => {
		const timer = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(timer);
	});
</script>

<main>
	<img src="/icons/android-chrome-192x192.png" alt="" width="96" height="96" />
	<h1>eSint</h1>
	{#if left.passed}
		<p>Het is pakjesavond!</p>
	{:else}
		<p>
			Nog <strong>{left.days}</strong> dagen, <strong>{left.hours}</strong> uur en
			<strong>{left.minutes}</strong> minuten tot pakjesavond.
		</p>
	{/if}
</main>

<style>
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 3rem 1rem;
		text-align: center;
	}
	h1 {
		color: #c62828;
	}
</style>
