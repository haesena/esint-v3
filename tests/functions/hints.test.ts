/** poemHint: membership and the daily limit per household (Firestore emulator, fake model). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HINTS_PER_DAY, poemHint, type Ask } from '../../functions/src/hints';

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
		expect(r).toEqual({ suggestions: ['hoek', 'zoek', 'broek'], remaining: HINTS_PER_DAY - 1 });
		// Papa shares the household's daily hints.
		const r2 = await poemHint(db, ask, 'uPapa', { groupId: 'gh', kind: 'nudge' }, now);
		expect(r2.remaining).toBe(HINTS_PER_DAY - 2);
		expect(prompts[0]).toContain('"boek"');
		// Per account, for the admin overview.
		expect((await db.doc('aiUsage/uMama').get()).data()).toMatchObject({
			count: 1,
			rhymes: 1,
			inputTokens: 300,
			outputTokens: 40
		});
		expect((await db.doc('aiUsage/uPapa').get()).data()).toMatchObject({ count: 1, nudge: 1 });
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
