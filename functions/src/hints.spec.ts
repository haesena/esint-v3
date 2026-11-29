import { describe, expect, it } from 'vitest';
import { askRhymes, buildPrompt, cleanHintInput, postProcess, type Ask } from './hints.js';
import { rhymeTail, rhymesWith } from './rhyme.js';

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

describe('rhyme check', () => {
	it('finds the part that has to rhyme', () => {
		expect(rhymeTail('Knochen', 'de')).toBe('ochen');
		expect(rhymeTail('Brocken', 'de')).toBe('oken');
		expect(rhymeTail('boek', 'nl')).toBe('oek');
		expect(rhymeTail('Sinterklaas', 'nl')).toBe('as');
		expect(rhymeTail('festes', 'de')).toBe('estes');
		expect(rhymeTail('zee', 'nl')).toBe('e');
	});

	it('keeps only real rhymes (German, Dutch)', () => {
		const de = ['kochen', 'Wochen', 'gebrochen', 'Rochen', 'Hunde', 'Dino', 'Brocken', 'Pfoten'];
		expect(de.filter((w) => rhymesWith('Knochen', w, 'de'))).toEqual([
			'kochen',
			'Wochen',
			'gebrochen',
			'Rochen'
		]);
		expect(rhymesWith('Bienen', 'ihnen', 'de')).toBe(true);
		expect(rhymesWith('Hund', 'bunt', 'de')).toBe(true);
		expect(rhymesWith('Bär', 'schwer', 'de')).toBe(true);
		const nl = ['zoek', 'hoek', 'een broek', 'boek', 'boom', 'vloek'];
		expect(nl.filter((w) => rhymesWith('boek', w, 'nl'))).toEqual([
			'zoek',
			'hoek',
			'een broek',
			'vloek'
		]);
		expect(rhymesWith('fiets', 'niets', 'nl')).toBe(true);
		expect(rhymesWith('mij', 'zei', 'nl')).toBe(true);
	});

	it('leaves the poem out of the rhyme prompt and asks again when too few rhyme', async () => {
		const prompts: string[] = [];
		const answers = [
			['Hunde', 'Dino', 'kochen', 'Wochen'],
			['gebrochen', 'versprochen', 'gerochen', 'pochen', 'Rochen']
		];
		const ask: Ask = (system, user) => {
			prompts.push(user);
			return Promise.resolve({
				suggestions: answers[prompts.length - 1] ?? [],
				inputTokens: 10,
				outputTokens: 5
			});
		};
		const input = cleanHintInput({
			kind: 'rhymes',
			word: 'Knochen',
			lang: 'de',
			gift: 'Dino',
			poem: 'Lucio war im Garten am graben'
		});
		const r = await askRhymes(ask, input);
		expect(r.suggestions).toEqual([
			'kochen',
			'Wochen',
			'gebrochen',
			'versprochen',
			'gerochen',
			'pochen',
			'Rochen'
		]);
		expect(r.inputTokens).toBe(20);
		expect(prompts[0]).toContain('-ochen');
		expect(prompts[0]).not.toContain('Garten');
		expect(prompts[1]).toContain('Hunde, Dino');
	});
});
