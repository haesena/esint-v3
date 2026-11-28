import { describe, expect, it } from 'vitest';
import { ALL_MESSAGES, LOCALES, detectLocale, format, tIn } from './index.svelte';
import { nl } from './nl';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
	it('exist for every key in every language and are not empty', () => {
		for (const locale of LOCALES) {
			for (const key of Object.keys(nl) as (keyof typeof nl)[]) {
				expect(ALL_MESSAGES[locale][key], `${locale}.${key}`).toBeTruthy();
			}
		}
	});

	it('use the same {placeholders} as Dutch', () => {
		for (const locale of LOCALES) {
			for (const key of Object.keys(nl) as (keyof typeof nl)[]) {
				expect(placeholders(ALL_MESSAGES[locale][key]), `${locale}.${key}`).toEqual(
					placeholders(nl[key])
				);
			}
		}
	});

	it('translate a message with parameters', () => {
		expect(tIn('nl', 'home.greeting', { name: 'Anna' })).toBe('Dag Anna!');
		expect(tIn('en', 'home.greeting', { name: 'Anna' })).toBe('Hi Anna!');
		expect(tIn('de', 'manage.validUntil', { date: '5. Dezember', name: 'Mama' })).toBe(
			'Gültig bis 5. Dezember · von Mama'
		);
	});
});

describe('format', () => {
	it('fills known placeholders and keeps unknown ones', () => {
		expect(format('{a} en {b}', { a: 1 })).toBe('1 en {b}');
		expect(format('geen', undefined)).toBe('geen');
	});
});

describe('detectLocale', () => {
	it('matches the first supported browser language', () => {
		expect(detectLocale(['nl-BE', 'en'])).toBe('nl');
		expect(detectLocale(['de-AT'])).toBe('de');
		expect(detectLocale(['es-ES', 'fr-BE'])).toBe('fr');
	});

	it('falls back to English', () => {
		expect(detectLocale(['es-ES'])).toBe('en');
		expect(detectLocale([])).toBe('en');
	});
});
