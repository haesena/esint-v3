/**
 * Events: a group is one Sinterklaas edition (as in eSint v2: next year gets a new group), so a
 * group has exactly one event holding its gifts and claims. `groups/{gid}.currentEventId` points
 * at it. The event is created on first use; until there's a screen to plan the evening it's set
 * for 5 December, 19:00 (Brussels time).
 * Groups migrated from v2 get this event from the migration, with their gifts and "taken" markers.
 */
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const EVENT_ID = 'sint';

/** 5 December of `year`, 19:00 in Brussels (CET = UTC+1 in December). */
export function defaultCelebration(year: number): Date {
	return new Date(Date.UTC(year, 11, 5, 18, 0, 0));
}

/** The season `now` belongs to: until the day after pakjesavond it's this year's, then next year's. */
export function seasonYear(now: Date): number {
	const year = now.getUTCFullYear();
	const over = new Date(Date.UTC(year, 11, 6, 23, 0, 0)); // 7 Dec 00:00 Brussels
	return now >= over ? year + 1 : year;
}

export async function ensureCurrentEvent(
	db: Firestore,
	uid: string,
	input: { groupId?: unknown },
	now = new Date()
) {
	const gid = typeof input.groupId === 'string' ? input.groupId : '';
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const groupRef = db.doc(`groups/${gid}`);

	return db.runTransaction(async (tx) => {
		const group = await tx.get(groupRef);
		if (!group.exists) throw new HttpsError('not-found', 'group-not-found');
		const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;
		if (!accounts[uid]) throw new HttpsError('permission-denied', 'not-a-member');

		const currentId = group.data()?.currentEventId as string | undefined;
		if (currentId) {
			const current = await tx.get(groupRef.collection('events').doc(currentId));
			if (current.exists) return { eventId: currentId, created: false };
		}

		const eventRef = groupRef.collection('events').doc(EVENT_ID);
		const existing = await tx.get(eventRef);
		if (!existing.exists) {
			const legacy = group.data()?.legacy === true;
			const year = seasonYear(now);
			tx.set(eventRef, {
				title: legacy ? 'Sinterklaas' : `Sinterklaas ${year}`,
				status: 'active',
				// Old v2 groups: the date isn't known; it's set when planning the evening.
				celebrationAt: legacy ? null : Timestamp.fromDate(defaultCelebration(year)),
				createdAt: FieldValue.serverTimestamp()
			});
		}
		tx.update(groupRef, { currentEventId: EVENT_ID });
		return { eventId: EVENT_ID, created: !existing.exists };
	});
}
