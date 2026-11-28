import {
	addDoc,
	collection,
	doc,
	serverTimestamp,
	updateDoc,
	writeBatch,
	deleteDoc
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import type { Gift, Wish } from './model';

/** Ask the ensureCurrentEvent function for this season's event (created on first use). */
const ensured = new Map<string, Promise<string>>();
export function ensureCurrentEvent(groupId: string): Promise<string> {
	let p = ensured.get(groupId);
	if (!p) {
		const call = httpsCallable<{ groupId: string }, { eventId: string }>(
			functions,
			'ensureCurrentEvent'
		);
		p = call({ groupId }).then((r) => r.data.eventId);
		p.catch(() => ensured.delete(groupId));
		ensured.set(groupId, p);
	}
	return p;
}

const eventDoc = (gid: string, eid: string) => doc(db, 'groups', gid, 'events', eid);

export interface Buyer {
	householdId: string;
	memberId: string;
}

/** "Ik koop dit": claim (visible to others) + gift (only for your household), in one batch. */
export function takeWish(
	gid: string,
	eid: string,
	recipientHouseholdId: string,
	wish: Wish,
	buyer: Buyer
) {
	const batch = writeBatch(db);
	batch.set(doc(eventDoc(gid, eid), 'claims', wish.id), { recipientHouseholdId, wishId: wish.id });
	batch.set(doc(eventDoc(gid, eid), 'gifts', wish.id), {
		buyerHouseholdId: buyer.householdId,
		recipientHouseholdId,
		wishId: wish.id,
		name: wish.name,
		forWhom: wish.forWhom ?? null,
		manual: false,
		deletedByOwner: false,
		createdBy: buyer.memberId,
		createdAt: serverTimestamp()
	});
	return batch.commit();
}

export function untakeWish(gid: string, eid: string, wishId: string) {
	const batch = writeBatch(db);
	batch.delete(doc(eventDoc(gid, eid), 'claims', wishId));
	batch.delete(doc(eventDoc(gid, eid), 'gifts', wishId));
	return batch.commit();
}

export function addManualGift(
	gid: string,
	eid: string,
	name: string,
	recipientHouseholdId: string,
	forWhom: string,
	buyer: Buyer
) {
	return addDoc(collection(eventDoc(gid, eid), 'gifts'), {
		buyerHouseholdId: buyer.householdId,
		recipientHouseholdId,
		wishId: null,
		name: name.trim().slice(0, 200),
		forWhom: forWhom.trim().slice(0, 60) || null,
		manual: true,
		deletedByOwner: false,
		createdBy: buyer.memberId,
		createdAt: serverTimestamp()
	});
}

export function updateManualGift(
	gid: string,
	eid: string,
	giftId: string,
	name: string,
	recipientHouseholdId: string,
	forWhom: string
) {
	return updateDoc(doc(eventDoc(gid, eid), 'gifts', giftId), {
		name: name.trim().slice(0, 200),
		recipientHouseholdId,
		forWhom: forWhom.trim().slice(0, 60) || null
	});
}

/** Delete a gift; a gift for a wish that still exists is "untaken" (claim removed too). */
export function removeGift(gid: string, eid: string, gift: Gift) {
	return gift.wishId
		? untakeWish(gid, eid, gift.wishId)
		: deleteDoc(doc(eventDoc(gid, eid), 'gifts', gift.id));
}
