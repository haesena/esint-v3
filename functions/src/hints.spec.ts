import { describe, expect, it } from 'vitest';
import { buildPrompt, cleanHintInput, postProcess } from './hints.js';

describe('hint input', () => {
	it('needs a known kind, and a word for rhymes', () => {
		expect(() => cleanHintInput({ kind: 'poem' })).toThrow('kind');
		expect(() => cleanHintInput({ kind: 'rhymes', word: ' ' })).toThrow('word-required');
		expect(cleanHintInput({ kind: 'nudge', lang: 'xx', stanza: 'a'.repeat(2000) })).toMatchObject({
			lang: 'nl',
			stanza: 'a'.repeat(1200)
		});
	});
});

describe('prompts', () => {
	it('never ask for the whole poem and include the context', () => {
		const p = buildPrompt(
			cleanHintInput({ kind: 'nudge', stanza: 'Sint zat te denken', forWhom: 'Lucas', lang: 'nl' })
		);
		expect(p.system).toContain('Never write the poem for them');
		expect(p.user).toContain('Lucas');
		expect(p.user).toContain('Sint zat te denken');
		const de = buildPrompt(
			cleanHintInput({
				kind: 'start',
				lang: 'de',
				gift: 'Dino',
				poem: 'Lucio war Garten am graben\nUmringt von Bienen und Raben',
				stanza: 'Lucio war Garten am graben\nUmringt von Bienen und Raben'
			})
		);
		expect(de.system).toContain('write every hint in German');
		expect(de.system).toContain('two lines that rhyme');
		expect(de.user).toContain('Dino');
		expect(de.user).toContain('Bienen und Raben');
		// The stanza is not repeated when it is the whole poem.
		expect(de.user.match(/Bienen und Raben/g)).toHaveLength(1);
		expect(buildPrompt(cleanHintInput({ kind: 'rhymes', word: 'boek' })).user).toContain('"boek"');
	});
});

describe('postProcess', () => {
	it('keeps rhymes short and unique', () => {
		expect(postProcess('rhymes', ['hoek', 'Hoek', ' zoek ', '"broek"', 'x'.repeat(40)])).toEqual([
			'hoek',
			'zoek',
			'broek'
		]);
	});

	it('gives example couplets of two lines, at most three', () => {
		expect(
			postProcess('start', [
				'Er grub ein Loch so tief und breit\nund fand den Dino nach langer Zeit\nnoch eine Zeile',
				'Zeile eins / Zeile zwei',
				'c',
				'd'
			])
		).toEqual([
			'Er grub ein Loch so tief und breit\nund fand den Dino nach langer Zeit',
			'Zeile eins\nZeile zwei',
			'c'
		]);
	});

	it('gives at most three nudges', () => {
		expect(postProcess('nudge', ['a', 'b', 'c', 'd'])).toHaveLength(3);
	});
});
