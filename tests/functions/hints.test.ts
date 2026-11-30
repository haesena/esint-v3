/** poemHint: membership and the daily limit per household (Firestore emulator, fake model). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HINTS_PER_DAY, RHYMES_PER_DAY, poemHint, type Ask } from '../../functions/src/hints';

const PROJECT = 'demo-esint';
const admin = getApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = getFirestore(admin);

beforeAll(async () => {
	await db.doc('groups/gh').set({ name: 'F', accounts: { uMama: 'mama', uPapa: 'papa' } });
	await db.doc('groups/gh/members/mama').set({ displayName: 'Mama', householdId: 'hM' });
	await db.doc('groups/gh/members/papa').set({ displayName: 'Papa', householdId: 'hM' });
});
afterAll(() => deleteAdminApp(admin));

describe('poemHint', () => {
	const prompts: string[] = [];
	const ask: Ask = (system, user) => {
		prompts.push(system + '\n' + user);
		return Promise.resolve({
			suggestions: ['hoek', 'zoek', 'broek'],
			inputTokens: 300,
			outputTokens: 40
		});
	};
	const now = new Date('2026-12-01T20:00:00Z');

	it('gives rhymes to group members and counts per household', async () => {
		const r = await poemHint(
			db,
			ask,
			'uMama',
			{ groupId: 'gh', kind: 'rhymes', word: 'boek' },
			now
		);
		// Rhyme words are free, and come from the rhyme list: no model call needed for "boek".
		expect(r.remaining).toBe(HINTS_PER_DAY);
		expect(r.suggestions).toEqual(expect.arrayContaining(['zoek', 'broek', 'hoek']));
		expect(prompts).toHaveLength(0);
		// Papa shares the household's daily hints.
		const r2 = await poemHint(db, ask, 'uPapa', { groupId: 'gh', kind: 'nudge' }, now);
		expect(r2.remaining).toBe(HINTS_PER_DAY - 1);
		// Per account, for the admin overview.
		expect((await db.doc('aiUsage/uMama').get()).data()).toMatchObject({
			count: 1,
			rhymes: 1,
			inputTokens: 0,
			outputTokens: 0
		});
		expect((await db.doc('aiUsage/uPapa').get()).data()).toMatchObject({
			count: 1,
			nudge: 1,
			inputTokens: 300,
			outputTokens: 40
		});
	});

	it('rhyme words are free: they do not use up the daily hints', async () => {
		const day = new Date('2026-12-03T20:00:00Z');
		const a = await poemHint(
			db,
			ask,
			'uMama',
			{ groupId: 'gh', kind: 'rhymes', word: 'boek' },
			day
		);
		const b = await poemHint(db, ask, 'uMama', { groupId: 'gh', kind: 'rhymes', word: 'zak' }, day);
		expect([a.remaining, b.remaining]).toEqual([HINTS_PER_DAY, HINTS_PER_DAY]);
		const c = await poemHint(db, ask, 'uMama', { groupId: 'gh', kind: 'nudge' }, day);
		expect(c.remaining).toBe(HINTS_PER_DAY - 1);
	});

	it('rhyme words still have a safety cap', async () => {
		const day = new Date('2026-12-04T20:00:00Z');
		await db.doc('groups/gh/hintUsage/hM-2026-12-04').set({ count: 0, rhymes: RHYMES_PER_DAY });
		await expect(
			poemHint(db, ask, 'uMama', { groupId: 'gh', kind: 'rhymes', word: 'boek' }, day)
		).rejects.toThrow('hint-limit');
	});

	it('stops at the daily limit', async () => {
		await db.doc('groups/gh/hintUsage/hM-2026-12-01').set({ count: HINTS_PER_DAY });
		await expect(poemHint(db, ask, 'uMama', { groupId: 'gh', kind: 'nudge' }, now)).rejects.toThrow(
			'hint-limit'
		);
		// A new day starts fresh.
		const r = await poemHint(
			db,
			ask,
			'uMama',
			{ groupId: 'gh', kind: 'start' },
			new Date('2026-12-02T08:00:00Z')
		);
		expect(r.remaining).toBe(HINTS_PER_DAY - 1);
	});

	it('refuses outsiders and works only when the key is set', async () => {
		await expect(poemHint(db, ask, 'stranger', { groupId: 'gh', kind: 'nudge' })).rejects.toThrow(
			'not-a-member'
		);
		await expect(poemHint(db, null, 'uMama', { groupId: 'gh', kind: 'nudge' })).rejects.toThrow(
			'hints-unavailable'
		);
	});
});
