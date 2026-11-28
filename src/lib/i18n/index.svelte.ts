import { nl, type MessageKey } from './nl';
import { en } from './en';
import { de } from './de';
import { fr } from './fr';

export const LOCALES = ['nl', 'en', 'de', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export type { MessageKey };

export const LOCALE_NAMES: Record<Locale, string> = {
	nl: 'Nederlands',
	en: 'English',
	de: 'Deutsch',
	fr: 'Français'
};

const MESSAGES: Record<Locale, Record<MessageKey, string>> = { nl, en, de, fr };
const STORAGE_KEY = 'esint.locale';

export function isLocale(value: unknown): value is Locale {
	return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Best match for the browser's languages (nl-BE → nl, de-AT → de, …); English otherwise. */
export function detectLocale(languages: readonly string[]): Locale {
	for (const lang of languages) {
		const base = lang.toLowerCase().split('-')[0];
		if (isLocale(base)) return base;
	}
	return 'en';
}

function initialLocale(): Locale {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (isLocale(saved)) return saved;
	} catch {
		// storage blocked: fall back to the browser language
	}
	return typeof navigator === 'undefined' ? 'nl' : detectLocale(navigator.languages ?? []);
}

class I18n {
	locale = $state<Locale>(typeof window === 'undefined' ? 'nl' : initialLocale());
}

export const i18n = new I18n();

export function setLocale(locale: Locale) {
	i18n.locale = locale;
	try {
		localStorage.setItem(STORAGE_KEY, locale);
	} catch {
		// not persisted; still applied for this session
	}
	if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

/** Fill {placeholders}. Exported for tests. */
export function format(template: string, params?: Record<string, string | number>): string {
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (match, name: string) =>
		name in params ? String(params[name]) : match
	);
}

/** Translate a key in the current language (reactive in components). */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
	return format(MESSAGES[i18n.locale][key] ?? nl[key], params);
}

/** Translate a message for a specific language (for tests). */
export function tIn(locale: Locale, key: MessageKey, params?: Record<string, string | number>) {
	return format(MESSAGES[locale][key], params);
}

/** Date/time formatting in the current language. */
export function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
	return date.toLocaleString(i18n.locale === 'nl' ? 'nl-BE' : i18n.locale, options);
}

export const ALL_MESSAGES = MESSAGES;
