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

	it('gives full example lines, one line each, at most three', () => {
		expect(
			postProcess('start', [
				'En toen kwam de Sint binnen met een zak',
				'Met zijn staf\nen nog een regel',
				'c',
				'd'
			])
		).toEqual(['En toen kwam de Sint binnen met een zak', 'Met zijn staf', 'c']);
	});

	it('gives at most three nudges', () => {
		expect(postProcess('nudge', ['a', 'b', 'c', 'd'])).toHaveLength(3);
	});
});
