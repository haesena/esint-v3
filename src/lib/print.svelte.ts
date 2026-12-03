/**
 * Printing a poem: the layout renders <PrintSheet> with the poem, and only that sheet is printed
 * (print styles hide the rest of the app).
 */
import { tick } from 'svelte';

export interface PrintablePoem {
	title: string;
	text: string;
	/** e.g. "Voor Lucas" */
	heading: string;
	/** e.g. "Sint" */
	signature: string;
}

export const printing = $state<{ poem: PrintablePoem | null }>({ poem: null });

export async function printPoem(poem: PrintablePoem) {
	printing.poem = poem;
	await tick();
	window.print();
	// Most browsers block in print(); some (mobile) return at once: clear after printing.
	const clear = () => (printing.poem = null);
	if (typeof window.onafterprint !== 'undefined') {
		window.addEventListener('afterprint', clear, { once: true });
	} else clear();
}
