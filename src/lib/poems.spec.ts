import { describe, expect, it } from 'vitest';
import { lastWordBefore, stanzaAt, stanzas } from './poems';

describe('stanzas', () => {
	it('splits on empty lines and drops empty stanzas', () => {
		const text =
			'Sint zat te denken\nwat hij Lucas zou schenken\n\n\nHij vond een boek\nin een hoek\n  \n';
		expect(stanzas(text)).toEqual([
			'Sint zat te denken\nwat hij Lucas zou schenken',
			'Hij vond een boek\nin een hoek'
		]);
	});

	it('handles Windows line endings and an empty poem', () => {
		expect(stanzas('a\r\nb\r\n\r\nc')).toEqual(['a\nb', 'c']);
		expect(stanzas('   ')).toEqual([]);
	});
});

describe('rhyme helper context', () => {
	const text = 'Sint zat te denken\nwat hij Lucas zou schenken\n\nHij vond een boek\nin een';
	it('finds the stanza around the cursor', () => {
		expect(stanzaAt(text, 5)).toBe('Sint zat te denken\nwat hij Lucas zou schenken');
		expect(stanzaAt(text, text.length)).toBe('Hij vond een boek\nin een');
	});

	it('finds the last word before the cursor', () => {
		expect(lastWordBefore(text, text.indexOf('\nin'))).toBe('boek');
		expect(lastWordBefore('Dag Sinterklaas! ', 17)).toBe('Sinterklaas');
		expect(lastWordBefore('', 0)).toBe('');
	});
});
