/**
 * Households (couples share one wishlist), as in eSint v2: no admin needed.
 *
 * - createHouseholdInvite: a member creates an invite link for their own household.
 * - joinHousehold: whoever opens it joins that household (and the group if needed). If their old
 *   household becomes empty, its wishes (with history) are merged into the new list and its gifts
 *   move along. Gifts between the two households (in either direction) would afterwards be gifts
 *   of the household to itself, i.e. spoilers: they are deleted with their "taken" markers.
 * - leaveHousehold: leave a shared household yourself, or remove someone from yours. The list
 *   stays with whoever remains; the person who leaves starts with an empty list.
 *
 * Everything runs in one Firestore transaction (Admin SDK, rules don't apply), so a merge
 * never half-happens.
 */
import { FieldValue, Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const INVITE_DAYS = 30;

interface MemberDoc {
	displayName: string;
	photoUrl: string | null;
	role: 'admin' | 'member';
	householdId: string;
	uid: string | null;
}

interface HouseholdDoc {
	name: string;
	listName: string;
	memberIds: string[];
}

export interface Profile {
	displayName: string;
	photoUrl: string | null;
}

const str = (v: unknown, max: number, fallback = '') =>
	typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback;

export function cleanProfile(input: unknown): Profile {
	const p = (input ?? {}) as Record<string, unknown>;
	const photo =
		typeof p.photoUrl === 'string' && p.photoUrl.startsWith('https://') ? p.photoUrl : null;
	return { displayName: str(p.displayName, 50, 'Sint'), photoUrl: photo };
}

/** "Anna", "Anna & Tom", "Anna, Tom & Lies" */
export function householdName(names: string[]): string {
	if (names.length <= 1) return names[0] ?? '';
	return `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}

async function getMember(tx: Transaction, db: Firestore, gid: string, uid: string) {
	const group = await tx.get(db.doc(`groups/${gid}`));
	if (!group.exists) throw new HttpsError('not-found', 'group-not-found');
	const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;
	const mid = accounts[uid] as string | undefined;
	if (!mid) return { group, mid: null, member: null };
	const member = await tx.get(db.doc(`groups/${gid}/members/${mid}`));
	return { group, mid, member: member.data() as MemberDoc };
}

async function memberNames(
	tx: Transaction,
	db: Firestore,
	gid: string,
	ids: string[],
	override: Record<string, string> = {}
) {
	const snaps = await Promise.all(
		ids.filter((id) => !(id in override)).map((id) => tx.get(db.doc(`groups/${gid}/members/${id}`)))
	);
	const names = new Map(snaps.map((s) => [s.id, String(s.data()?.displayName ?? '')]));
	return ids.map((id) => override[id] ?? names.get(id) ?? '');
}

export async function createHouseholdInvite(
	db: Firestore,
	uid: string,
	input: { groupId?: unknown }
) {
	const gid = str(input.groupId, 100);
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const ref = db.collection('invites').doc();
	await db.runTransaction(async (tx) => {
		const { group, mid, member } = await getMember(tx, db, gid, uid);
		if (!mid || !member) throw new HttpsError('permission-denied', 'not-a-member');
		const household = (
			await tx.get(db.doc(`groups/${gid}/households/${member.householdId}`))
		).data() as HouseholdDoc | undefined;
		if (!household) throw new HttpsError('failed-precondition', 'household-not-found');
		tx.set(ref, {
			type: 'household',
			groupId: gid,
			groupName: String(group.data()?.name ?? ''),
			householdId: member.householdId,
			listName: household.listName,
			memberId: null,
			memberName: null,
			createdBy: uid,
			createdByName: member.displayName,
			createdAt: FieldValue.serverTimestamp(),
			expiresAt: Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86_400_000),
			revoked: false
		});
	});
	return { inviteId: ref.id };
}

export async function joinHousehold(
	db: Firestore,
	uid: string,
	input: { inviteId?: unknown; profile?: unknown }
) {
	const inviteId = str(input.inviteId, 100);
	if (!inviteId) throw new HttpsError('invalid-argument', 'invite-required');
	const profile = cleanProfile(input.profile);

	return db.runTransaction(async (tx) => {
		// ---------- reads (all reads must happen before writes) ----------
		const invite = (await tx.get(db.doc(`invites/${inviteId}`))).data();
		if (!invite || invite.type !== 'household')
			throw new HttpsError('not-found', 'invite-not-found');
		if (invite.revoked === true || (invite.expiresAt as Timestamp).toMillis() < Date.now()) {
			throw new HttpsError('failed-precondition', 'invite-expired');
		}
		const gid = String(invite.groupId);
		const hid = String(invite.householdId);
		const groupRef = db.doc(`groups/${gid}`);
		const targetRef = db.doc(`groups/${gid}/households/${hid}`);
		const target = (await tx.get(targetRef)).data() as HouseholdDoc | undefined;
		if (!target) throw new HttpsError('failed-precondition', 'household-not-found');

		const { mid: existingMid, member } = await getMember(tx, db, gid, uid);
		if (member?.householdId === hid) return { status: 'already', groupId: gid, householdId: hid };

		const mid = existingMid ?? db.collection(`groups/${gid}/members`).doc().id;
		const oldHid = member?.householdId ?? null;
		const oldRef = oldHid ? db.doc(`groups/${gid}/households/${oldHid}`) : null;
		const old = oldRef ? ((await tx.get(oldRef)).data() as HouseholdDoc | undefined) : undefined;
		const remaining = (old?.memberIds ?? []).filter((id) => id !== mid);
		const emptied = Boolean(oldRef && remaining.length === 0);

		// Data of the old household that moves along when it is emptied.
		const wishes = emptied && oldRef ? (await tx.get(oldRef.collection('wishes'))).docs : [];
		const histories = await Promise.all(wishes.map((w) => tx.get(w.ref.collection('history'))));
		const events = emptied ? (await tx.get(groupRef.collection('events'))).docs : [];
		const perEvent = await Promise.all(
			events.map(async (e) => ({
				event: e.ref,
				bought: (await tx.get(e.ref.collection('gifts').where('buyerHouseholdId', '==', oldHid)))
					.docs,
				receivedGifts: (
					await tx.get(e.ref.collection('gifts').where('recipientHouseholdId', '==', oldHid))
				).docs,
				receivedClaims: (
					await tx.get(e.ref.collection('claims').where('recipientHouseholdId', '==', oldHid))
				).docs
			}))
		);

		const newMemberIds = [...target.memberIds, mid];
		const targetNames = await memberNames(tx, db, gid, newMemberIds, {
			[mid]: member?.displayName ?? profile.displayName
		});
		const remainingNames = remaining.length ? await memberNames(tx, db, gid, remaining) : [];

		// ---------- writes ----------
		let movedWishes = 0;
		let removedSpoilers = 0;
		if (emptied && oldRef) {
			wishes.forEach((w, i) => {
				const to = targetRef.collection('wishes').doc(w.id);
				tx.set(to, w.data());
				for (const h of histories[i].docs) {
					tx.set(to.collection('history').doc(h.id), h.data());
					tx.delete(h.ref);
				}
				tx.delete(w.ref);
				movedWishes++;
			});
			for (const { event, bought, receivedGifts, receivedClaims } of perEvent) {
				// Gifts between the two households would become gifts to yourself: spoilers.
				const spoiledClaims = new Set<string>();
				const removeSpoiler = (g: (typeof bought)[number]) => {
					tx.delete(g.ref);
					const wishId: unknown = g.data().wishId;
					if (typeof wishId === 'string') spoiledClaims.add(wishId);
					removedSpoilers++;
				};
				for (const g of bought) {
					if (g.data().recipientHouseholdId === hid) removeSpoiler(g);
					else tx.update(g.ref, { buyerHouseholdId: hid });
				}
				for (const g of receivedGifts) {
					if (g.data().buyerHouseholdId === hid) removeSpoiler(g);
					else tx.update(g.ref, { recipientHouseholdId: hid });
				}
				for (const c of receivedClaims) {
					if (!spoiledClaims.has(c.id)) tx.update(c.ref, { recipientHouseholdId: hid });
				}
				// "Taken" markers of spoiled gifts: on the old household (handled above) or the new one.
				for (const wishId of spoiledClaims) tx.delete(event.collection('claims').doc(wishId));
			}
			tx.delete(oldRef);
		} else if (oldRef && old) {
			tx.update(oldRef, { memberIds: remaining, name: householdName(remainingNames) });
		}

		if (member) {
			tx.update(db.doc(`groups/${gid}/members/${mid}`), { householdId: hid });
		} else {
			// Not in the group yet: join it straight into this household.
			tx.set(db.doc(`groups/${gid}/members/${mid}`), {
				displayName: profile.displayName,
				photoUrl: profile.photoUrl,
				role: 'member',
				householdId: hid,
				uid,
				inviteId
			});
			tx.update(groupRef, { [`accounts.${uid}`]: mid });
		}
		tx.update(targetRef, { memberIds: newMemberIds, name: householdName(targetNames) });

		return { status: 'joined', groupId: gid, householdId: hid, movedWishes, removedSpoilers };
	});
}

export async function leaveHousehold(
	db: Firestore,
	uid: string,
	input: { groupId?: unknown; memberId?: unknown; listName?: unknown }
) {
	const gid = str(input.groupId, 100);
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');

	return db.runTransaction(async (tx) => {
		const { mid: myMid, member: me } = await getMember(tx, db, gid, uid);
		if (!myMid || !me) throw new HttpsError('permission-denied', 'not-a-member');
		const leavingId = str(input.memberId, 100, myMid);
		const householdRef = db.doc(`groups/${gid}/households/${me.householdId}`);
		const household = (await tx.get(householdRef)).data() as HouseholdDoc | undefined;
		if (!household || !household.memberIds.includes(leavingId)) {
			// You can only remove people from your own household.
			throw new HttpsError('permission-denied', 'not-in-your-household');
		}
		if (household.memberIds.length < 2) throw new HttpsError('failed-precondition', 'last-member');

		const leaving = (
			await tx.get(db.doc(`groups/${gid}/members/${leavingId}`))
		).data() as MemberDoc;
		const remaining = household.memberIds.filter((id) => id !== leavingId);
		const remainingNames = await memberNames(tx, db, gid, remaining);

		const newRef = db.collection(`groups/${gid}/households`).doc();
		tx.set(newRef, {
			name: leaving.displayName,
			listName: str(input.listName, 100, leaving.displayName),
			memberIds: [leavingId]
		});
		tx.update(db.doc(`groups/${gid}/members/${leavingId}`), { householdId: newRef.id });
		tx.update(householdRef, { memberIds: remaining, name: householdName(remainingNames) });
		return { status: 'left', householdId: newRef.id };
	});
}
