/**
 * Rhyme helper for poems, like clues in a game: the writers ask for help only when stuck, and the
 * AI never writes the poem for them.
 * - rhymes: words that rhyme with a given word
 * - nudge:  two or three ideas, in full sentences, for what could come next (no poem lines)
 * - start:  two or three example couplets (two lines that rhyme) to continue the poem, as
 *           inspiration to rewrite
 * Context: the whole poem so far, the stanza at the cursor, the gift and who it is for, and the
 * language of the poem (chosen by the writers or recognised by the app).
 * Limited per household per day (HINTS_PER_DAY); looking up rhyme words is free and doesn't
 * count, with only a generous safety cap (RHYMES_PER_DAY). Uses Claude Haiku via the Anthropic API.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';

export const HINTS_PER_DAY = 30;
/** Rhyme words don't count as hints; this only guards against runaway use. */
export const RHYMES_PER_DAY = 200;
export const HINT_MODEL = 'claude-haiku-5-5';

export type HintKind = 'rhymes' | 'nudge' | 'start';
const KINDS: HintKind[] = ['rhymes', 'nudge', 'start'];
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

/** System and user prompt for one hint request. */
export function buildPrompt(input: HintInput): { system: string; user: string } {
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
	if (input.kind === 'rhymes') {
		return {
			system:
				COMMON(input.lang) +
				` Task: give 8 to 12 words or very short expressions (max 3 words) that rhyme with the ` +
				`given word (end rhyme, as in a Sinterklaas poem), most usable first. Prefer everyday ` +
				`words; include a few funny ones. Only the words, no explanations.`,
			user: `Word: "${input.word}"${context ? `\n\n${context}` : ''}`
		};
	}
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

/** Enforce the clue rules on what the model returned. */
export function postProcess(kind: HintKind, raw: string[]): string[] {
	const clean = raw.map((s) => s.trim().replace(/^["“'«]+|["”'»]+$/g, '')).filter(Boolean);
	const seen = new Set<string>();
	const unique = clean.filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
	if (kind === 'rhymes') return unique.filter((s) => s.length <= 30).slice(0, 12);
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
			max_tokens: 1024,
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

	const { system, user } = buildPrompt(hint);
	const answer = await ask(system, user);
	await db.runTransaction(async (tx) => {
		const u = (await tx.get(userRef)).data() ?? {};
		tx.update(userRef, {
			inputTokens: Number(u.inputTokens ?? 0) + answer.inputTokens,
			outputTokens: Number(u.outputTokens ?? 0) + answer.outputTokens
		});
	});
	return {
		suggestions: postProcess(hint.kind, answer.suggestions),
		remaining: HINTS_PER_DAY - used
	};
}
