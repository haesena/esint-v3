/**
 * Rhyme sound of a word from its pronunciation (IPA): the stressed vowel and everything after
 * it, written the same way for sounds that are the same. Two words rhyme when their rhyme sound
 * is the same: Knochen /ˈknɔxn̩/ and Wochen /ˈvɔxn̩/ → "ɔxn".
 * French has no stress marks: there the last vowel counts (chapeau /ʃapo/ → "o").
 */

export type Lang = 'nl' | 'en' | 'de' | 'fr';

/** Vowel letters in IPA (plus the marks that belong to a vowel: length, nasal, non-syllabic). */
const VOWEL = 'aeiouyɑɒæɐəɛɜɪɔʊʌøœɶɤɯɘɵɞɨʉɚɝ';
const isVowel = (c: string) => VOWEL.includes(c);
/** Reduced vowels: never the stressed one (Dutch and German endings -e, -en, -er). */
const REDUCED = 'əɐɚ';

/** Same sound, same spelling: drop marks that don't matter for a rhyme. */
function normalize(ipa: string, lang: Lang): string {
	let s = ipa
		.normalize('NFD')
		.replace(/[/[\]().]/g, '')
		.replace(/ˌ/g, '')
		// Tie bars, syllabic and non-syllabic marks, aspiration, glottal stop.
		.replace(/[̩̯̥͜͡ʰʔ]/g, '')
		.replace(/ɡ/g, 'g')
		.replace(/ɹ|ɾ|ʀ|r/g, 'r')
		.replace(/ʁ/g, 'r')
		.replace(/ɫ/g, 'l');
	if (lang === 'de') {
		// -en is said both ways: [ən] and [n̩].
		s = s
			.replace(/ə([nlm])$/, '$1')
			.replace(/ər$/, 'ɐ')
			// -ben/-pen and -gen/-ken are also written with m and ŋ (/ˈʁaːbm̩/, /ˈzaːɡŋ̍/).
			.replace(/([bp])m$/, '$1n')
			.replace(/([gk])ŋ$/, '$1n');
	}
	if (lang === 'nl') {
		// Final -n after schwa is mostly silent; diphthongs written in more than one way.
		s = s
			.replace(/ən$/, 'ə')
			.replace(/ɛi|ɛɪ|ɛj/g, 'ɛi')
			.replace(/ʌu|ɑu|ɔu/g, 'ʌu');
	}
	if (lang === 'en') {
		s = s.replace(/ɝ/g, 'ɚ').replace(/ər/g, 'ɚ');
	}
	return s.trim();
}

/** The rhyme sound of one pronunciation, or '' when it has no vowel. */
export function rhymeKey(ipa: string, lang: Lang): string {
	const s = normalize(ipa.split(',')[0] ?? '', lang);
	const chars = [...s];
	let start = -1;
	const stress = s.lastIndexOf('ˈ');
	if (lang !== 'fr' && stress >= 0) {
		// First vowel after the last stress mark.
		const after = [...s.slice(stress + 1)];
		const at = after.findIndex(isVowel);
		if (at >= 0) start = chars.length - after.length + at;
	}
	if (start < 0) {
		// No stress mark: the last full vowel (French: simply the last vowel).
		for (let i = chars.length - 1; i >= 0; i--) {
			if (!isVowel(chars[i])) continue;
			if (lang !== 'fr' && REDUCED.includes(chars[i]) && start < 0) {
				const earlier = chars.slice(0, i).some((c) => isVowel(c) && !REDUCED.includes(c));
				if (earlier) continue;
			}
			// Take the whole vowel (diphthong): go back over vowel letters.
			start = i;
			while (start > 0 && isVowel(chars[start - 1])) start--;
			break;
		}
	}
	if (start < 0) return '';
	return chars.slice(start).join('').replace(/ˈ/g, '');
}
