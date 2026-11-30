import { describe, expect, it } from 'vitest';
import { buildLists } from './build';
import { rhymeKey } from './ipa';

describe('rhyme sound from pronunciation', () => {
	it('takes the stressed vowel and everything after it', () => {
		expect(rhymeKey('/ˈknɔxn̩/', 'de')).toBe('ɔxn');
		expect(rhymeKey('/ɡəˈbʁɔxn̩/', 'de')).toBe('ɔxn');
		expect(rhymeKey('/ˈbuːk/', 'nl')).toBe('uːk');
		expect(rhymeKey('/ˈɡɪft/', 'en')).toBe('ɪft');
	});

	it('writes the same sound the same way', () => {
		expect(rhymeKey('/ˈʁaːbm̩/', 'de')).toBe(rhymeKey('/ˈɡʁaːbn̩/', 'de'));
		expect(rhymeKey('/ˈkɔxən/', 'de')).toBe(rhymeKey('/ˈvɔxn̩/', 'de'));
		expect(rhymeKey('/ˈloː.pə(n)/', 'nl')).toBe(rhymeKey('/ˈhoːpən/', 'nl'));
	});

	it('French: the last vowel', () => {
		expect(rhymeKey('/ʃapo/', 'fr')).toBe('o');
		expect(rhymeKey('/fɛt/', 'fr')).toBe('ɛt');
	});

	it('first pronunciation only; no stress mark: last full vowel', () => {
		expect(rhymeKey('/ˈkɔxn̩/, /ˈkoːxn̩/', 'de')).toBe('ɔxn');
		expect(rhymeKey('/zak/', 'nl')).toBe('ak');
		expect(rhymeKey('/zakə/', 'nl')).toBe('akə');
	});
});

describe('building the lists', () => {
	it('keeps frequent words only, grouped by rhyme sound, most frequent first', () => {
		const ipa =
			'Knochen\t/ˈknɔxn̩/\nWochen\t/ˈvɔxn̩/\nRochen\t/ˈʁɔxn̩/\nZ2\t/ˈtsɛt/\nselten\t/ˈzɛltn̩/';
		const freq = 'wochen 900\nknochen 50\nrochen 3\nz2 1';
		expect(buildLists(ipa, freq, 'de')).toEqual({
			groups: { ɔxn: ['Wochen', 'Knochen', 'Rochen'] },
			words: 3
		});
	});
});
