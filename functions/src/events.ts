/**
 * Events: one per Sinterklaas season ("Sinterklaas 2026"), holding that year's gifts and claims.
 * `groups/{gid}.currentEventId` points at the active one. Until there's a screen to plan the
 * evening, the event is created automatically for 5 December, 19:00 (Brussels time), and after
 * that evening the next year's event takes over.
 */
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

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
		const current = currentId ? await tx.get(groupRef.collection('events').doc(currentId)) : null;
		const celebration = current?.data()?.celebrationAt as Timestamp | undefined;
		const stillCurrent =
			current?.exists &&
			current.data()?.status === 'active' &&
			(!celebration || celebration.toMillis() + 30 * 3_600_000 > now.getTime());
		if (stillCurrent && currentId) return { eventId: currentId, created: false };

		const year = seasonYear(now);
		const eventId = `sint-${year}`;
		const eventRef = groupRef.collection('events').doc(eventId);
		const existing = await tx.get(eventRef);
		if (current?.exists && currentId !== eventId) tx.update(current.ref, { status: 'archived' });
		if (!existing.exists) {
			tx.set(eventRef, {
				title: `Sinterklaas ${year}`,
				status: 'active',
				celebrationAt: Timestamp.fromDate(defaultCelebration(year)),
				createdAt: FieldValue.serverTimestamp()
			});
		} else if (existing.data()?.status !== 'active') {
			tx.update(eventRef, { status: 'active' });
		}
		tx.update(groupRef, { currentEventId: eventId });
		return { eventId, created: !existing.exists };
	});
}
