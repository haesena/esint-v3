/**
 * Leaving a group (callable `leaveGroup`), as in eSint v2:
 * - On a shared list you just step off it; the list stays with your partner.
 * - Alone on your list: the list with its wishes is deleted, the gifts your household bought are
 *   removed (those wishes become free again), and gifts others bought for you stay with them,
 *   marked "wish deleted".
 * - The last admin leaving makes another member admin; the last member leaving deletes the group.
 */
import {
	FieldPath,
	FieldValue,
	type DocumentReference,
	type Firestore
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { householdName } from './households.js';

interface MemberData {
	displayName?: string;
	role?: string;
	householdId?: string;
	uid?: string | null;
}

export async function leaveGroup(db: Firestore, uid: string, input: { groupId?: unknown }) {
	const gid = typeof input.groupId === 'string' ? input.groupId : '';
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const groupRef = db.doc(`groups/${gid}`);

	const result = await db.runTransaction(async (tx) => {
		// --- reads ---
		const group = await tx.get(groupRef);
		if (!group.exists) throw new HttpsError('not-found', 'group-not-found');
		const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;
		const mid = accounts[uid];
		if (!mid) throw new HttpsError('permission-denied', 'not-a-member');

		const members = await tx.get(groupRef.collection('members'));
		const me = members.docs.find((m) => m.id === mid);
		const myData = (me?.data() ?? {}) as MemberData;
		const others = members.docs.filter((m) => m.id !== mid);
		if (others.length === 0) return { status: 'deleted' as const };

		const hid = myData.householdId ?? '';
		const householdRef = groupRef.collection('households').doc(hid);
		const household = await tx.get(householdRef);
		const memberIds = (household.data()?.memberIds ?? []) as string[];
		const alone = memberIds.filter((id) => id !== mid).length === 0;

		const deletes: DocumentReference[] = [];
		const updates: [DocumentReference, Record<string, unknown>][] = [];

		if (alone && household.exists) {
			const wishes = await tx.get(householdRef.collection('wishes'));
			for (const w of wishes.docs) {
				const history = await tx.get(w.ref.collection('history'));
				deletes.push(...history.docs.map((h) => h.ref), w.ref);
			}
			deletes.push(householdRef);

			const events = await tx.get(groupRef.collection('events'));
			for (const e of events.docs) {
				const [bought, forMe, claimsForMe] = await Promise.all([
					tx.get(e.ref.collection('gifts').where('buyerHouseholdId', '==', hid)),
					tx.get(e.ref.collection('gifts').where('recipientHouseholdId', '==', hid)),
					tx.get(e.ref.collection('claims').where('recipientHouseholdId', '==', hid))
				]);
				for (const g of bought.docs) {
					deletes.push(g.ref);
					const wishId: unknown = g.data().wishId;
					if (typeof wishId === 'string') deletes.push(e.ref.collection('claims').doc(wishId));
				}
				for (const g of forMe.docs) updates.push([g.ref, { deletedByOwner: true, wishId: null }]);
				deletes.push(...claimsForMe.docs.map((c) => c.ref));
			}
		} else if (household.exists) {
			const remaining = memberIds.filter((id) => id !== mid);
			const names = remaining.map((id) =>
				String((members.docs.find((m) => m.id === id)?.data() as MemberData)?.displayName ?? '')
			);
			updates.push([householdRef, { memberIds: remaining, name: householdName(names) }]);
		}

		// Somebody has to stay admin.
		const adminLeft = others.some((m) => (m.data() as MemberData).role === 'admin');
		if (myData.role === 'admin' && !adminLeft) {
			const next =
				others.find((m) => (m.data() as MemberData).uid) ??
				[...others].sort((a, b) =>
					String((a.data() as MemberData).displayName).localeCompare(
						String((b.data() as MemberData).displayName)
					)
				)[0];
			updates.push([next.ref, { role: 'admin' }]);
		}

		// --- writes ---
		for (const [ref, data] of updates) tx.update(ref, data);
		for (const ref of new Map(deletes.map((r) => [r.path, r])).values()) tx.delete(ref);
		if (me) tx.delete(me.ref);
		tx.update(groupRef, new FieldPath('accounts', uid), FieldValue.delete());
		return { status: 'left' as const };
	});

	if (result.status === 'left') {
		// Secret gifts and poems are personal: they go with the person who leaves.
		const events = await groupRef.collection('events').get();
		for (const e of events.docs) {
			const [gifts, poems] = await Promise.all([
				e.ref.collection('secretGifts').where('ownerUid', '==', uid).get(),
				e.ref.collection('secretPoems').where('ownerUid', '==', uid).get()
			]);
			await Promise.all([...gifts.docs, ...poems.docs].map((d) => d.ref.delete()));
		}
	}

	if (result.status === 'deleted') {
		// Last member: remove the whole group and its invite links.
		await db.recursiveDelete(groupRef);
		const invites = await db.collection('invites').where('groupId', '==', gid).get();
		await Promise.all(invites.docs.map((d) => d.ref.delete()));
	}
	return result;
}
