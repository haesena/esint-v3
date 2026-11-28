import { describe, expect, it } from 'vitest';
import { stanzas } from './poems';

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
