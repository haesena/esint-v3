/**
 * Recognise the language of a poem (nl, en, de, fr) from common words. Instant and free; good
 * enough for these four languages from about one line of text. null = not sure yet.
 */
export type PoemLanguage = 'nl' | 'en' | 'de' | 'fr';
export const POEM_LANGUAGES: PoemLanguage[] = ['nl', 'en', 'de', 'fr'];

const WORDS: Record<PoemLanguage, string[]> = {
	nl: [
		'de',
		'het',
		'een',
		'en',
		'is',
		'van',
		'dat',
		'die',
		'niet',
		'zijn',
		'op',
		'je',
		'ik',
		'met',
		'hij',
		'zij',
		'wat',
		'voor',
		'maar',
		'nog',
		'ook',
		'naar',
		'toch',
		'heeft',
		'zou',
		'wij',
		'jij',
		'zo',
		'als',
		'bij',
		'er',
		'wel',
		'sint',
		'zwarte',
		'cadeau',
		'pakjes',
		'dag',
		'zat',
		'altijd',
		'heel',
		'jouw'
	],
	en: [
		'the',
		'and',
		'is',
		'of',
		'to',
		'a',
		'in',
		'that',
		'it',
		'you',
		'he',
		'she',
		'was',
		'for',
		'on',
		'with',
		'his',
		'her',
		'are',
		'but',
		'not',
		'this',
		'what',
		'have',
		'all',
		'they',
		'your',
		'my',
		'so',
		'we',
		'when',
		'there',
		'who',
		'gift',
		'always',
		'very'
	],
	de: [
		'der',
		'die',
		'das',
		'und',
		'ist',
		'nicht',
		'ein',
		'eine',
		'zu',
		'mit',
		'sich',
		'auf',
		'den',
		'dem',
		'des',
		'du',
		'ich',
		'er',
		'sie',
		'wir',
		'war',
		'auch',
		'noch',
		'nur',
		'wie',
		'am',
		'im',
		'von',
		'für',
		'aus',
		'bei',
		'mal',
		'immer',
		'dein',
		'sein',
		'hat',
		'dass',
		'nikolaus',
		'geschenk',
		'sehr',
		'umringt'
	],
	fr: [
		'le',
		'la',
		'les',
		'et',
		'est',
		'un',
		'une',
		'des',
		'du',
		'de',
		'que',
		'qui',
		'pas',
		'il',
		'elle',
		'je',
		'tu',
		'nous',
		'vous',
		'dans',
		'pour',
		'avec',
		'sur',
		'au',
		'aux',
		'ce',
		'cette',
		'mais',
		'son',
		'sa',
		'ses',
		'ton',
		'ta',
		'très',
		'toujours',
		'saint',
		'cadeau',
		'où',
		'était'
	]
};

const SETS = Object.fromEntries(POEM_LANGUAGES.map((l) => [l, new Set(WORDS[l])])) as Record<
	PoemLanguage,
	Set<string>
>;

export function detectLanguage(text: string): PoemLanguage | null {
	const words = text.toLowerCase().match(/[\p{L}’']+/gu) ?? [];
	if (words.length < 3) return null;
	const score = Object.fromEntries(POEM_LANGUAGES.map((l) => [l, 0])) as Record<
		PoemLanguage,
		number
	>;
	for (const w of words) for (const l of POEM_LANGUAGES) if (SETS[l].has(w)) score[l]++;
	// Letters only some languages use.
	if (/[äöüß]/i.test(text)) score.de += 2;
	if (/[éèêàçùœ]/i.test(text)) score.fr += 2;
	if (/ij/i.test(text)) score.nl += 1;
	const ranked = POEM_LANGUAGES.slice().sort((a, b) => score[b] - score[a]);
	const [best, second] = ranked;
	if (score[best] < 2 || score[best] === score[second]) return null;
	return best;
}
