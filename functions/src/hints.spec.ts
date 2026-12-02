import { describe, expect, it } from 'vitest';
import {
	askRhymes,
	buildPrompt,
	smoothPoem,
	cleanHintInput,
	generateRhymes,
	postProcess,
	type Ask
} from './hints.js';
import { findRhymes } from './rhymeDict.js';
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

	it('unknown words: leaves the poem out and asks again when too few rhyme', async () => {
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
		const r = await generateRhymes(ask, input);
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

describe('rhyme lists', () => {
	it('find rhymes by pronunciation, without the word itself or longer forms of it', () => {
		const de = findRhymes('Knochen', 'de');
		expect(de).toEqual(expect.arrayContaining(['Wochen', 'gebrochen', 'versprochen', 'Kochen']));
		expect(de).not.toContain('Knochen');
		expect(de).not.toContain('Brocken');
		const graben = findRhymes('graben', 'de');
		expect(graben).toEqual(expect.arrayContaining(['haben', 'Raben', 'Knaben']));
		expect(graben).not.toContain('begraben');
		expect(findRhymes('boek', 'nl')).toEqual(expect.arrayContaining(['zoek', 'broek', 'hoek']));
		expect(findRhymes('gift', 'en')).toEqual(expect.arrayContaining(['lift', 'shift']));
	});

	it('use the end of a compound, and the last word of an expression', () => {
		expect(findRhymes('pakjesavond', 'nl')).toEqual(expect.arrayContaining(['mond', 'rond']));
		expect(findRhymes('mit dem Knochen!', 'de')).toContain('Wochen');
	});

	it('put words that share more of the ending first in big groups (French)', () => {
		const fr = findRhymes('cadeau', 'fr');
		expect(fr.slice(0, 4).every((w) => w.endsWith('deau'))).toBe(true);
		expect(fr.slice(0, 20)).toEqual(expect.arrayContaining(['bateau', 'gâteau']));
	});

	it('the model only picks from real rhymes; small groups need no model', async () => {
		const asked: string[] = [];
		const ask: Ask = (system, user) => {
			asked.push(user);
			return Promise.resolve({
				suggestions: ['gebrochen', 'Hunde', 'Wochen', 'Dino'],
				inputTokens: 50,
				outputTokens: 10
			});
		};
		const r = await askRhymes(ask, cleanHintInput({ kind: 'rhymes', word: 'Knochen', lang: 'de' }));
		expect(r.suggestions.slice(0, 2)).toEqual(['gebrochen', 'Wochen']);
		expect(r.suggestions).toHaveLength(12);
		expect(r.suggestions).not.toContain('Hunde');
		expect(asked[0]).toContain('versprochen');
		const boek = await askRhymes(ask, cleanHintInput({ kind: 'rhymes', word: 'boek', lang: 'nl' }));
		expect(boek.suggestions).toContain('zoek');
		expect(boek.inputTokens).toBe(0);
		expect(asked).toHaveLength(1);
	});
});

describe('smoothing a poem', () => {
	const poem =
		'Lucio war im Garten am graben\nUmringt von Bienen und Raben\n\nSeine Schaufel stößt auf etwas Festes!';

	it('takes reworked lines only when they keep their last word', () => {
		expect(
			smoothPoem(poem, [
				'Im Garten war Lucio am Graben,',
				'umringt von Bienen und von Raben.',
				'',
				'Da stößt die Schaufel auf was Hartes!'
			])
		).toBe(
			'Im Garten war Lucio am Graben,\numringt von Bienen und von Raben.\n\nSeine Schaufel stößt auf etwas Festes!'
		);
	});

	it('keeps empty lines where they were, and gives nothing back without a change', () => {
		expect(smoothPoem(poem, ['Lucio war im Garten am graben\nUmringt von Bienen und Raben'])).toBe(
			''
		);
		expect(smoothPoem(poem, [])).toBe('');
	});

	it('asks to keep the rhymes and the poem as it is, in its own language', () => {
		const p = buildPrompt(cleanHintInput({ kind: 'smooth', poem, lang: 'de', gift: 'Dino' }));
		expect(p.system).toContain('same last word');
		expect(p.system).toContain('German');
		expect(p.user).toContain('Bienen und Raben');
		expect(() => cleanHintInput({ kind: 'smooth', poem: ' ' })).toThrow('poem-required');
	});
});
