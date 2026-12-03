<script lang="ts">
	import { printing } from './print.svelte';

	/** The printed poem: only this is visible on paper (see the print styles below). */
	const poem = $derived(printing.poem);
</script>

{#if poem}
	<article class="print-sheet" aria-hidden="true">
		{#if poem.heading}<p class="for">{poem.heading}</p>{/if}
		{#if poem.title}<h1>{poem.title}</h1>{/if}
		<div class="text">{poem.text}</div>
		<p class="signature">{poem.signature}</p>
	</article>
{/if}

<style>
	.print-sheet {
		display: none;
	}
	@media print {
		:global(body > *:not(:has(.print-sheet))),
		:global(body *:has(.print-sheet) > *:not(:has(.print-sheet)):not(.print-sheet)) {
			display: none !important;
		}
		:global(html),
		:global(body) {
			background: #fff !important;
		}
		.print-sheet {
			display: block;
			color: #000;
			font-family: Georgia, 'Times New Roman', serif;
			font-size: 13pt;
			line-height: 1.55;
			/* The poem as a block in the middle of the page, "Sint" right under it. */
			width: fit-content;
			min-width: 9cm;
			max-width: 15cm;
			margin: 1cm auto 0;
		}
		.for {
			margin: 0 0 0.4cm;
			font-size: 11pt;
			font-style: italic;
		}
		h1 {
			margin: 0 0 0.6cm;
			font-size: 18pt;
			font-weight: normal;
		}
		.text {
			white-space: pre-wrap;
		}
		.signature {
			margin: 0.8cm 0 0;
			text-align: right;
			font-style: italic;
		}
	}
	@page {
		margin: 2cm;
	}
</style>
