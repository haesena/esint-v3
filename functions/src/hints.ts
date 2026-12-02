/**
 * Rhyme helper for poems, like clues in a game: the writers ask for help only when stuck, and the
 * AI never writes the poem for them.
 * - rhymes: words that rhyme with a given word
 * - nudge:  two or three ideas, in full sentences, for what could come next (no poem lines)
 * - start:  two or three example couplets (two lines that rhyme) to continue the poem, as
 *           inspiration to rewrite
 * - smooth: on request, the writers' own poem reworked to read fluently, every line keeping its
 *           last word (the rhyme); shown as a proposal they can take over or not
 * Context: the whole poem so far, the stanza at the cursor, the gift and who it is for, and the
 * language of the poem (chosen by the writers or recognised by the app).
 * Limited per household per day (HINTS_PER_DAY); looking up rhyme words is free and doesn't
 * count, with only a generous safety cap (RHYMES_PER_DAY). Uses Claude Haiku via the Anthropic API.
 * Rhyme words come from our own rhyme lists (pronunciation dictionaries, see rhymeDict.ts); the
 * model only picks the most usable ones. For words not in the lists the model suggests rhymes
 * (given only the word, not the poem), and they are checked against the rhyme sound.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { canCheckRhyme, rhymeTail, rhymesWith } from './rhyme.js';
import { findRhymes, rhymeSound } from './rhymeDict.js';

export const HINTS_PER_DAY = 30;
/** Rhyme words don't count as hints; this only guards against runaway use. */
export const RHYMES_PER_DAY = 200;
export const HINT_MODEL = 'claude-haiku-5-5';

export type HintKind = 'rhymes' | 'nudge' | 'start' | 'smooth';
const KINDS: HintKind[] = ['rhymes', 'nudge', 'start', 'smooth'];
const LANGS = { nl: 'Dutch', en: 'English', de: 'German', fr: 'French' } as const;
type Lang = keyof typeof LANGS;

export interface HintInput {
	kind: HintKind;
	word: string;
	/** The whole poem so far. */
	poem: string;
	/** The stanza at the cursor. */
	stanza: string;
	/** The gift the poem goes with, e.g. "Dino". */
	gift: string;
	forWhom: string;
	/** Language of the poem: the hints are written in it. */
	lang: Lang;
}

/** The model call, injectable for tests. Returns the raw suggestions and the tokens used. */
export type Ask = (
	system: string,
	user: string
) => Promise<{ suggestions: string[]; inputTokens: number; outputTokens: number }>;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanHintInput(input: Record<string, unknown>): HintInput {
	const kind = KINDS.find((k) => k === input.kind);
	if (!kind) throw new HttpsError('invalid-argument', 'kind');
	const lang = (Object.keys(LANGS) as Lang[]).find((l) => l === input.lang) ?? 'nl';
	const word = str(input.word, 40);
	if (kind === 'rhymes' && !word) throw new HttpsError('invalid-argument', 'word-required');
	if (kind === 'smooth' && !str(input.poem, 4000)) {
		throw new HttpsError('invalid-argument', 'poem-required');
	}
	return {
		kind,
		word,
		poem: str(input.poem, 4000),
		stanza: str(input.stanza, 1200),
		gift: str(input.gift, 120),
		forWhom: str(input.forWhom, 60),
		lang
	};
}

const COMMON = (lang: Lang) =>
	`You help a family write Sinterklaas poems (the Dutch/Flemish tradition of funny rhyming poems ` +
	`signed "Sint" that accompany a gift). The writers want to write the poem themselves; you only ` +
	`give hints when they are stuck, like clues in a game. Never write the poem for them: no ` +
	`stanzas, only the kind of hint asked for below. The poem is written in ${LANGS[lang]}: write ` +
	`every hint in ${LANGS[lang]}, also when the instructions here are in English. Make the hints ` +
	`fit this poem: its subject, the gift and the person it is for. Keep it warm and ` +
	`light-hearted; nothing hurtful.`;

/**
 * Smoothing (asked for by the writers): their own poem, reworked so it reads fluently, with
 * every line keeping its last word (the rhyme). The writers see it as a proposal first.
 */
export function smoothPrompt(input: HintInput): { system: string; user: string } {
	const lang = LANGS[input.lang];
	return {
		system:
			`You help a family polish a Sinterklaas poem they wrote themselves (the Dutch/Flemish ` +
			`tradition of funny rhyming poems signed "Sint" that accompany a gift). The poem is in ` +
			`${lang}; keep it in ${lang}. Rework the lines so the poem reads fluently when read ` +
			`aloud: natural word order, a steady rhythm, lines of similar length. Strict rules: ` +
			`keep exactly the same lines and stanzas (same number, same order); every line must ` +
			`end with exactly the same last word as the original line, so the rhymes stay; keep ` +
			`the content, names, jokes and the writers' own voice; change as little as needed and ` +
			`leave lines that already flow as they are. Return the poem as a list: one item per ` +
			`line, and an empty string for each empty line between stanzas.`,
		user: [
			input.forWhom ? `The poem is for: ${input.forWhom}.` : '',
			input.gift ? `The gift it comes with: ${input.gift}.` : '',
			`The poem:\n"""\n${input.poem}\n"""`
		]
			.filter(Boolean)
			.join('\n\n')
	};
}

/** The last word of a line, to compare rhymes (case and punctuation don't matter). */
const lastWord = (line: string) =>
	(line.match(/[\p{L}\p{N}'’-]+(?=[^\p{L}\p{N}]*$)/u)?.[0] ?? '')
		.toLowerCase()
		.replace(/^['’-]+|['’-]+$/g, '');

/**
 * The smoothed poem, line by line against the original: a line is only replaced when it still
 * ends with the same word; empty lines stay where they were. '' when nothing changed.
 */
export function smoothPoem(original: string, raw: string[]): string {
	const lines = original.replace(/\r\n/g, '\n').split('\n');
	const proposed = raw
		.flatMap((s) => s.split('\n'))
		.map((s) => s.trim())
		.filter(Boolean);
	let i = 0;
	let changed = false;
	const out = lines.map((line) => {
		if (!line.trim()) return line;
		const candidate = proposed[i++]?.slice(0, 200);
		if (!candidate || !lastWord(line) || lastWord(candidate) !== lastWord(line)) return line;
		if (candidate !== line.trim()) changed = true;
		return candidate;
	});
	return changed ? out.join('\n') : '';
}

/** System and user prompt for one hint request. */
export function buildPrompt(input: HintInput): { system: string; user: string } {
	if (input.kind === 'smooth') return smoothPrompt(input);
	const context = [
		input.forWhom ? `The poem is for: ${input.forWhom}.` : '',
		input.gift ? `The gift it comes with: ${input.gift}.` : '',
		input.poem ? `The poem so far:\n"""\n${input.poem}\n"""` : '',
		input.stanza && input.stanza !== input.poem
			? `The stanza they are working on now:\n"""\n${input.stanza}\n"""`
			: ''
	]
		.filter(Boolean)
		.join('\n\n');
	if (input.kind === 'rhymes') return rhymePrompt(input);
	if (input.kind === 'nudge') {
		return {
			system:
				COMMON(input.lang) +
				` Task: give 2 or 3 ideas for what the next line or stanza could be about: a theme, ` +
				`an image, a funny angle. Write each idea as one or two full sentences (max 35 words), ` +
				`as a suggestion or a question ("What if Sint noticed that …?"), never as a poem line ` +
				`and without rhyme.`,
			user: context || 'They have not written anything yet. Give ideas for how to begin.'
		};
	}
	return {
		system:
			COMMON(input.lang) +
			` Task: give 2 or 3 different example couplets to continue the poem: each exactly two ` +
			`lines that rhyme with each other (end rhyme), following on from what is already ` +
			`written, about the same subject, in the same rhythm, and where it fits, playing on the ` +
			`gift. Put the two lines of a couplet in one suggestion, separated by a line break. ` +
			`They are examples for inspiration: the writers rewrite them in their own words.`,
		user: context || 'They have not written anything yet. Give possible opening couplets.'
	};
}

/** Rhyme words: only the rhyme counts, so no poem as context. */
export function rhymePrompt(
	input: HintInput,
	notRhymes: string[] = []
): { system: string; user: string } {
	const lang = LANGS[input.lang];
	const tail = canCheckRhyme(input.lang) ? rhymeTail(input.word, input.lang) : '';
	return {
		system:
			`You find rhyme words for a Sinterklaas poem in ${lang}. Give 12 to 16 ${lang} words ` +
			`that rhyme with the given word: a pure end rhyme, where the stressed vowel and ` +
			`everything after it sound exactly the same (German "Knochen": kochen, Wochen, ` +
			`gebrochen, versprochen, gerochen, pochen; Dutch "boek": zoek, hoek, broek, vloek, ` +
			`bezoek). Words that only sound a bit alike (Brocken, Hunde) or are about the same ` +
			`subject are not rhymes: leave them out. A short expression (max 3 words) is fine if ` +
			`its last word rhymes. Everyday words first; a few funny ones are welcome. Only the ` +
			`words, no explanations.`,
		user: [
			`Word: "${input.word}"`,
			tail ? `Every word must end in the sound "-${tail}".` : '',
			input.gift ? `If it helps choose between rhymes, the poem is about: ${input.gift}.` : '',
			notRhymes.length ? `These do NOT rhyme, don't give them again: ${notRhymes.join(', ')}.` : ''
		]
			.filter(Boolean)
			.join('\n')
	};
}

/** How many rhyme words are shown. */
const RHYMES_SHOWN = 12;

/** Picking from real rhymes: the model only chooses, it can't add words. */
export function pickPrompt(input: HintInput, words: string[]): { system: string; user: string } {
	const lang = LANGS[input.lang];
	return {
		system:
			`You help a family write a light-hearted Sinterklaas poem in ${lang}. From the list of ` +
			`words that rhyme with the given word, pick the ${RHYMES_SHOWN} most usable ones: ` +
			`everyday words first, a few funny ones are welcome; skip names, very rare, crude or ` +
			`sad words. Only words from the list, spelled exactly as in the list, best first.`,
		user: [
			`Word: "${input.word}"`,
			input.gift ? `The poem goes with this gift: ${input.gift}.` : '',
			`Rhyme words: ${words.join(', ')}`
		]
			.filter(Boolean)
			.join('\n')
	};
}

/**
 * Rhyme words: from our rhyme lists when the word is known (the model picks the best ones; with
 * 12 or fewer no model call is needed), otherwise suggested by the model and checked.
 */
export async function askRhymes(ask: Ask, input: HintInput) {
	const pool = findRhymes(input.word, input.lang);
	if (pool.length >= 3) {
		if (pool.length <= RHYMES_SHOWN) return { suggestions: pool, inputTokens: 0, outputTokens: 0 };
		const { system, user } = pickPrompt(input, pool);
		let answer = { suggestions: [] as string[], inputTokens: 0, outputTokens: 0 };
		try {
			answer = await ask(system, user);
		} catch (e) {
			// The list itself is good enough: show the most frequent ones.
			console.error('Picking rhymes failed', e);
		}
		const byLc = new Map(pool.map((w) => [w.toLowerCase(), w]));
		const picked = [
			...new Set(
				answer.suggestions
					.map((s) => byLc.get(s.trim().toLowerCase()))
					.filter((w): w is string => !!w)
			)
		];
		for (const w of pool) if (picked.length < RHYMES_SHOWN && !picked.includes(w)) picked.push(w);
		return {
			suggestions: picked.slice(0, RHYMES_SHOWN),
			inputTokens: answer.inputTokens,
			outputTokens: answer.outputTokens
		};
	}
	return generateRhymes(ask, input);
}

/** Does a suggested word rhyme? By pronunciation when both words are in our lists. */
function rhymeOk(input: HintInput, candidate: string): boolean {
	const a = rhymeSound(input.word, input.lang);
	const b = rhymeSound(candidate, input.lang);
	if (a && b) return a === b;
	return !canCheckRhyme(input.lang) || rhymesWith(input.word, candidate, input.lang);
}

/**
 * Words not in our lists: the model suggests rhymes; keep only words that really rhyme, and ask
 * once more when some didn't rhyme and too few are left.
 */
export async function generateRhymes(ask: Ask, input: HintInput) {
	const tokens = { inputTokens: 0, outputTokens: 0 };
	const good: string[] = [];
	const bad: string[] = [];
	for (let round = 0; round < 2; round++) {
		const { system, user } = rhymePrompt(input, bad);
		const answer = await ask(system, user);
		tokens.inputTokens += answer.inputTokens;
		tokens.outputTokens += answer.outputTokens;
		for (const w of postProcess('rhymes', answer.suggestions)) {
			const ok = rhymeOk(input, w);
			const known = [...good, ...bad].some((x) => x.toLowerCase() === w.toLowerCase());
			if (!known) (ok ? good : bad).push(w);
		}
		// Ask again only when words were dropped and too few are left.
		if (good.length >= 6 || bad.length === 0) break;
	}
	return { suggestions: good.slice(0, RHYMES_SHOWN), ...tokens };
}

/** Enforce the clue rules on what the model returned. */
export function postProcess(kind: HintKind, raw: string[]): string[] {
	const clean = raw.map((s) => s.trim().replace(/^["“'«]+|["”'»]+$/g, '')).filter(Boolean);
	const seen = new Set<string>();
	const unique = clean.filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
	if (kind === 'rhymes') return unique.filter((s) => s.length <= 30).slice(0, 20);
	if (kind === 'nudge') return unique.map((s) => s.slice(0, 240)).slice(0, 3);
	// Example couplets: two lines each (never a whole stanza), not too long.
	return unique
		.map((s) =>
			s
				.split(/\n|\s*\/\s*/)
				.map((line) => line.trim().slice(0, 120))
				.filter(Boolean)
				.slice(0, 2)
				.join('\n')
		)
		.filter(Boolean)
		.slice(0, 3);
}

/** Real model call (Claude Haiku), structured output = a list of strings. */
export function anthropicAsk(apiKey: string): Ask {
	const client = new Anthropic({ apiKey });
	const format = zodOutputFormat(z.object({ suggestions: z.array(z.string()) }));
	return async (system, user) => {
		const res = await client.messages.parse({
			model: HINT_MODEL,
			max_tokens: 4096,
			// Short answers; thinking adds latency here.
			thinking: { type: 'disabled' },
			system,
			messages: [{ role: 'user', content: user }],
			output_config: { format }
		});
		const tokens = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
		if (res.stop_reason === 'refusal') return { suggestions: [], ...tokens };
		return { suggestions: res.parsed_output?.suggestions ?? [], ...tokens };
	};
}

const today = (now: Date) => now.toISOString().slice(0, 10);

export async function poemHint(
	db: Firestore,
	ask: Ask | null,
	uid: string,
	input: Record<string, unknown>,
	now = new Date()
): Promise<{ suggestions: string[]; remaining: number }> {
	const gid = str(input.groupId, 100);
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const hint = cleanHintInput(input);
	if (!ask) throw new HttpsError('failed-precondition', 'hints-unavailable');

	const groupRef = db.doc(`groups/${gid}`);
	const group = await groupRef.get();
	const mid = (group.data()?.accounts as Record<string, string> | undefined)?.[uid];
	if (!group.exists || !mid) throw new HttpsError('permission-denied', 'not-a-member');
	const member = await groupRef.collection('members').doc(mid).get();
	const hid = String(member.data()?.householdId ?? mid);

	// Count first (also failed calls count: keeps it a game, and the costs predictable).
	// Per household per day (the limit) and per account (admin overview, aiUsage/{uid}).
	const usageRef = groupRef.collection('hintUsage').doc(`${hid}-${today(now)}`);
	const userRef = db.doc(`aiUsage/${uid}`);
	const used = await db.runTransaction(async (tx) => {
		const [usage, mine] = await Promise.all([tx.get(usageRef), tx.get(userRef)]);
		const n = Number(usage.data()?.count ?? 0);
		const rhymes = Number(usage.data()?.rhymes ?? 0);
		if (hint.kind === 'rhymes') {
			// Free: rhyme words don't use up the household's hints.
			if (rhymes >= RHYMES_PER_DAY) throw new HttpsError('resource-exhausted', 'hint-limit');
			tx.set(usageRef, { count: n, rhymes: rhymes + 1, day: today(now) });
		} else {
			if (n >= HINTS_PER_DAY) throw new HttpsError('resource-exhausted', 'hint-limit');
			tx.set(usageRef, { count: n + 1, rhymes, day: today(now) });
		}
		const u: Record<string, unknown> = mine.data() ?? {};
		tx.set(userRef, {
			...u,
			count: Number(u.count ?? 0) + 1,
			[hint.kind]: Number(u[hint.kind] ?? 0) + 1,
			firstAt: u.firstAt ?? now,
			lastAt: now
		});
		return hint.kind === 'rhymes' ? n : n + 1;
	});

	const prompt = buildPrompt(hint);
	const answer =
		hint.kind === 'rhymes' ? await askRhymes(ask, hint) : await ask(prompt.system, prompt.user);
	await db.runTransaction(async (tx) => {
		const u = (await tx.get(userRef)).data() ?? {};
		tx.update(userRef, {
			inputTokens: Number(u.inputTokens ?? 0) + answer.inputTokens,
			outputTokens: Number(u.outputTokens ?? 0) + answer.outputTokens
		});
	});
	const suggestions =
		hint.kind === 'smooth'
			? [smoothPoem(hint.poem, answer.suggestions)].filter(Boolean)
			: postProcess(hint.kind, answer.suggestions);
	return { suggestions, remaining: HINTS_PER_DAY - used };
}
