/**
 * Builds the rhyme lists the poem helper uses (functions/data/rhymes/{lang}.json).
 *
 *   node scripts/rhymes/build.ts            download the sources and write the lists
 *   node scripts/rhymes/build.ts --cache d  keep the downloads in directory d (faster reruns)
 *
 * Sources (downloaded, not stored in the repository):
 * - pronunciations: open-dict-data/ipa-dict (MIT; data from Wiktionary, CC BY-SA, and the CMU
 *   Pronouncing Dictionary)
 * - word frequencies: hermitdave/FrequencyWords, 2018 (MIT; data from OpenSubtitles, CC BY-SA 4.0)
 *
 * Only the 50,000 most frequent words per language are kept: words people actually use in a
 * poem, and small enough (well under 1 MB per language) to load in the function.
 * Output: { "<rhyme sound>": ["word", …] } with the words of each group most frequent first.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rhymeKey, type Lang } from './ipa.ts';

const IPA = 'https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data';
const FREQ = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018';
const LANGS: { lang: Lang; ipa: string }[] = [
	{ lang: 'nl', ipa: 'nl' },
	{ lang: 'de', ipa: 'de' },
	{ lang: 'fr', ipa: 'fr_FR' },
	{ lang: 'en', ipa: 'en_US' }
];
const OUT = 'functions/data/rhymes';

const args = process.argv.slice(2);
const cache = args.includes('--cache') ? args[args.indexOf('--cache') + 1] : null;

async function download(url: string, name: string): Promise<string> {
	const file = cache ? join(cache, name) : null;
	if (file && existsSync(file)) return readFileSync(file, 'utf8');
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${res.status} for ${url}`);
	const text = await res.text();
	if (file) {
		mkdirSync(cache!, { recursive: true });
		writeFileSync(file, text);
	}
	return text;
}

/** A plain word: letters, maybe an apostrophe or hyphen inside; no names in capitals only. */
const WORD = /^\p{L}[\p{L}'’-]*\p{L}$/u;

export function buildLists(ipaText: string, freqText: string, lang: Lang) {
	const rank = new Map<string, number>();
	freqText.split('\n').forEach((line, i) => {
		const word = line.split(' ')[0]?.trim().toLowerCase();
		if (word && !rank.has(word)) rank.set(word, i);
	});
	const seen = new Map<string, { word: string; key: string; rank: number }>();
	for (const line of ipaText.split('\n')) {
		const [word, ipa] = line.split('\t');
		if (!word || !ipa || !WORD.test(word)) continue;
		const lc = word.toLowerCase();
		const r = rank.get(lc);
		if (r === undefined || seen.has(lc)) continue;
		const key = rhymeKey(ipa, lang);
		if (key) seen.set(lc, { word, key, rank: r });
	}
	const groups: Record<string, string[]> = {};
	for (const e of [...seen.values()].sort((a, b) => a.rank - b.rank)) {
		(groups[e.key] ??= []).push(e.word);
	}
	return { groups, words: seen.size };
}

if (import.meta.main) {
	mkdirSync(OUT, { recursive: true });
	for (const { lang, ipa } of LANGS) {
		const [ipaText, freqText] = await Promise.all([
			download(`${IPA}/${ipa}.txt`, `ipa-${ipa}.txt`),
			download(`${FREQ}/${lang}/${lang}_50k.txt`, `freq-${lang}.txt`)
		]);
		const { groups, words } = buildLists(ipaText, freqText, lang);
		const json = JSON.stringify(groups);
		writeFileSync(join(OUT, `${lang}.json`), json + '\n');
		console.log(
			`${lang}: ${words} words, ${Object.keys(groups).length} rhyme sounds, ${Math.round(json.length / 1024)} KB`
		);
	}
}
