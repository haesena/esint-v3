import { describe, expect, it } from 'vitest';
import { detectLanguage } from './language';

describe('detectLanguage', () => {
	it('recognises the four languages from a line or two', () => {
		expect(detectLanguage('Lucio war Garten am graben\nUmringt von Bienen und Raben')).toBe('de');
		expect(detectLanguage('Sinterklaas zat eens te denken\nwat hij Lucas toch zou schenken')).toBe(
			'nl'
		);
		expect(detectLanguage('Saint Nicholas came down the street\nwith a gift and a treat')).toBe(
			'en'
		);
		expect(detectLanguage('Saint Nicolas est venu ce soir\navec un cadeau dans son tiroir')).toBe(
			'fr'
		);
	});

	it('is not sure about very short or unclear text', () => {
		expect(detectLanguage('Lucio')).toBeNull();
		expect(detectLanguage('Dino Dino Dino')).toBeNull();
	});
});
