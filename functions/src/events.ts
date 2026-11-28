/**
 * Events: a group is one Sinterklaas edition (as in eSint v2: next year gets a new group), so a
 * group has exactly one event holding its gifts and claims. `groups/{gid}.currentEventId` points
 * at it. The event is created on first use; until there's a screen to plan the evening it's set
 * for 5 December, 19:00 (Brussels time).
 *
 * Groups migrated from v2 had their gifts and "taken" markers in a separate `v2-archive` event.
 * That is merged into the group's event here (once), so wishes taken in v2 show as taken.
 */
import {
	FieldValue,
	Timestamp,
	type DocumentReference,
	type Firestore,
	type WriteBatch
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const LEGACY_EVENT_ID = 'v2-archive';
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

	const result = await db.runTransaction(async (tx) => {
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

	await mergeLegacyEvent(db, groupRef, result.eventId);
	return result;
}

/** Batched writes that commit every ~400 operations (Firestore limit is 500). */
function batcher(db: Firestore) {
	let batch: WriteBatch = db.batch();
	let ops = 0;
	const commits: Promise<unknown>[] = [];
	return {
		set(ref: DocumentReference, data: Record<string, unknown>) {
			batch.set(ref, data);
			if (++ops >= 400) this.flush();
		},
		delete(ref: DocumentReference) {
			batch.delete(ref);
			if (++ops >= 400) this.flush();
		},
		flush() {
			if (ops > 0) commits.push(batch.commit());
			batch = db.batch();
			ops = 0;
		},
		async done() {
			this.flush();
			await Promise.all(commits);
		}
	};
}

/**
 * Move gifts and claims of the v2 archive into the group's event, then delete the archive.
 * Safe to run twice (e.g. two people opening the group at the same time).
 * - A gift for a wish gets the wish id as id (like gifts taken in v3), so it can be untaken.
 *   If that id is already used by another gift (bought twice), it keeps its old id and is no
 *   longer tied to the wish, so both buyers can still remove their own gift.
 * - A claim is only added where the wish isn't taken yet in the event.
 */
export async function mergeLegacyEvent(
	db: Firestore,
	groupRef: DocumentReference,
	eventId: string
): Promise<{ gifts: number; claims: number }> {
	if (eventId === LEGACY_EVENT_ID) return { gifts: 0, claims: 0 };
	const legacyRef = groupRef.collection('events').doc(LEGACY_EVENT_ID);
	const eventRef = groupRef.collection('events').doc(eventId);
	const [legacy, oldGifts, oldClaims, gifts, claims] = await Promise.all([
		legacyRef.get(),
		legacyRef.collection('gifts').get(),
		legacyRef.collection('claims').get(),
		eventRef.collection('gifts').get(),
		eventRef.collection('claims').get()
	]);
	if (!legacy.exists && oldGifts.empty && oldClaims.empty) return { gifts: 0, claims: 0 };

	const giftIds = new Map(gifts.docs.map((d) => [d.id, d.data()]));
	const claimIds = new Set(claims.docs.map((d) => d.id));
	const w = batcher(db);
	let movedGifts = 0;
	let movedClaims = 0;

	for (const old of oldGifts.docs) {
		const g = old.data();
		const wishId = typeof g.wishId === 'string' && !g.deletedByOwner ? g.wishId : null;
		const atWishId = wishId ? giftIds.get(wishId) : undefined;
		const sameGift = atWishId?.legacyGiftId === old.id; // merged before
		const id = wishId && (!atWishId || sameGift) ? wishId : old.id;
		// Bought twice: keep it as a separate gift, no longer tied to the wish.
		const data = { ...g, wishId: id === wishId ? wishId : null, legacyGiftId: old.id };
		w.set(eventRef.collection('gifts').doc(id), data);
		giftIds.set(id, data);
		w.delete(old.ref);
		movedGifts++;
	}
	for (const old of oldClaims.docs) {
		if (!claimIds.has(old.id)) {
			w.set(eventRef.collection('claims').doc(old.id), old.data());
			claimIds.add(old.id);
			movedClaims++;
		}
		w.delete(old.ref);
	}
	w.delete(legacyRef);
	await w.done();
	return { gifts: movedGifts, claims: movedClaims };
}
