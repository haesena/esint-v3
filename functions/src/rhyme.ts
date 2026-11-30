/**
 * A simple spelling-based rhyme check for Dutch and German, where spelling follows the sound
 * closely enough: two words rhyme when the stressed vowel and everything after it sound the same
 * ("Knochen" and "kochen": -ochen). Used to drop words the model offers that don't rhyme.
 * English and French spelling is too far from the sound for this, so they are not checked.
 */

export type RhymeLang = 'nl' | 'en' | 'de' | 'fr';

export const canCheckRhyme = (lang: RhymeLang) => lang === 'nl' || lang === 'de';

const VOWELS = /[aeiouyäöü]+/g;

/** Write sounds that are the same in the same way. */
function normalize(word: string, lang: RhymeLang): string {
	let w = word
		.toLowerCase()
		.normalize('NFD')
		// Keep ä, ö, ü (they are other sounds), drop other accents (é, è, ë …).
		.replace(/([aou])̈/g, (_, v: string) => ({ a: 'ä', o: 'ö', u: 'ü' })[v] ?? v)
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^a-zäöüß]/g, '');
	if (lang === 'de') {
		w = w
			.replace(/ß/g, 'ss')
			.replace(/äu/g, 'eu')
			.replace(/ä/g, 'e')
			.replace(/ai/g, 'ei')
			.replace(/ey/g, 'ei')
			.replace(/ie/g, 'i')
			.replace(/ah/g, 'a')
			.replace(/eh/g, 'e')
			.replace(/oh/g, 'o')
			.replace(/uh/g, 'u')
			.replace(/ih/g, 'i');
	} else {
		w = w.replace(/ij/g, 'ei').replace(/y/g, 'ei').replace(/au/g, 'ou');
	}
	return (
		w
			.replace(/ck/g, 'k')
			.replace(/ph/g, 'f')
			.replace(/th/g, 't')
			.replace(/dt$/, 't')
			// Final d sounds like t (Hund, bunt; hond, bont).
			.replace(/d$/, 't')
	);
}

/**
 * The part of the word that has to rhyme: from the last stressed vowel to the end. A final
 * syllable with a single "e" (-e, -en, -er, -el …) is unstressed, so then the vowel before it
 * counts ("Knochen" → "ochen", "boek" → "oek").
 */
export function rhymeTail(word: string, lang: RhymeLang): string {
	const last = word.trim().split(/\s+/).pop() ?? '';
	const w = normalize(last, lang);
	const groups = [...w.matchAll(VOWELS)];
	if (groups.length === 0) return w;
	let g = groups[groups.length - 1];
	if (groups.length > 1 && g[0] === 'e' && /^e[^aeiouyäöü]{0,2}$/.test(w.slice(g.index))) {
		g = groups[groups.length - 2];
	}
	// Long and short vowels written double or single are close enough for a Sinterklaas poem.
	return w.slice(g.index).replace(/(.)\1+/g, '$1');
}

/** Does `candidate` rhyme with `word`? (Not the same word.) */
export function rhymesWith(word: string, candidate: string, lang: RhymeLang): boolean {
	const a = word.trim().toLowerCase();
	const b = (candidate.trim().split(/\s+/).pop() ?? '').toLowerCase();
	if (!b || a === b) return false;
	return rhymeTail(word, lang) === rhymeTail(candidate, lang);
}
