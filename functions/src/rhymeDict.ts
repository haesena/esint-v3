/**
 * Rhyme words from our own lists (functions/data/rhymes/{lang}.json, built by
 * scripts/rhymes/build.ts from pronunciation dictionaries): words are grouped by their rhyme
 * sound, most frequent first. Loaded once per language and kept in memory.
 */
import { readFileSync } from 'node:fs';

export type DictLang = 'nl' | 'en' | 'de' | 'fr';

interface Dict {
	groups: Record<string, string[]>;
	/** Lowercase word → rhyme sound. */
	index: Map<string, string>;
}

const loaded = new Map<DictLang, Dict | null>();

function load(lang: DictLang): Dict | null {
	if (loaded.has(lang)) return loaded.get(lang) ?? null;
	let dict: Dict | null = null;
	try {
		const url = new URL(`../data/rhymes/${lang}.json`, import.meta.url);
		const groups = JSON.parse(readFileSync(url, 'utf8')) as Record<string, string[]>;
		const index = new Map<string, string>();
		for (const [key, words] of Object.entries(groups)) {
			for (const w of words) if (!index.has(w.toLowerCase())) index.set(w.toLowerCase(), key);
		}
		dict = { groups, index };
	} catch (e) {
		console.error('No rhyme list for', lang, e);
	}
	loaded.set(lang, dict);
	return dict;
}

/** The word to rhyme on: the last word, without punctuation. */
const lastWord = (text: string) =>
	(text.trim().split(/\s+/).pop() ?? '').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').toLowerCase();

/** Rhyme sound of a word, if it is in the list. */
export function rhymeSound(word: string, lang: DictLang): string | undefined {
	return load(lang)?.index.get(lastWord(word));
}

/**
 * Words that rhyme with `word`, most usable first. The word itself and words that only add
 * something in front (graben → begraben) don't count. Words that are not in the list, like
 * compounds (pakjesavond) or names, use the longest known end of the word (avond, then vond).
 */
export function findRhymes(word: string, lang: DictLang, max = 60): string[] {
	const dict = load(lang);
	const w = lastWord(word);
	if (!dict || w.length < 2) return [];
	const found: string[] = [];
	const add = (base: string) => {
		const key = dict.index.get(base);
		if (!key) return;
		for (const c of dict.groups[key] ?? []) {
			const lc = c.toLowerCase();
			// Longer forms of the same word (graben → begraben) are no real rhyme.
			if (lc === w || lc.endsWith(w) || lc.endsWith(base)) continue;
			if (!found.some((f) => f.toLowerCase() === lc)) found.push(c);
		}
	};
	add(w);
	for (let i = 1; found.length < 3 && w.length - i >= 3; i++) add(w.slice(i));
	return rankBySpelling(found, w).slice(0, max);
}

/**
 * In big groups (French: everything ending in "o") the words that also share more of the
 * ending come first: cadeau → gâteau, bateau before trop, photo. Otherwise most frequent first.
 */
function rankBySpelling(words: string[], w: string): string[] {
	if (words.length <= 40) return words;
	const shared = (c: string) => {
		const a = c.toLowerCase();
		let n = 0;
		while (n < Math.min(a.length, w.length, 4) && a[a.length - 1 - n] === w[w.length - 1 - n]) n++;
		return n;
	};
	return words
		.map((c, i) => ({ c, i, s: shared(c) }))
		.sort((a, b) => b.s - a.s || a.i - b.i)
		.map((x) => x.c);
}
