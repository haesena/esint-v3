import { t } from './i18n/index.svelte';
import {
	Timestamp,
	collection,
	doc,
	getDoc,
	onSnapshot,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	writeBatch,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './firebase';

/** Invite links (`invites/{id}`). memberId set = personal claim link for that member. */
export interface Invite {
	id: string;
	/** 'household': join someone's wishlist (created by a Cloud Function). Missing = group invite. */
	type?: 'group' | 'household';
	householdId?: string;
	listName?: string;
	groupId: string;
	groupName: string;
	memberId: string | null;
	memberName: string | null;
	createdBy: string;
	createdByName: string;
	expiresAt: Date;
	revoked: boolean;
}

export const INVITE_DAYS = 30;

export interface Me {
	uid: string;
	displayName: string;
	photoUrl: string | null;
}

const httpsOrNull = (url: string | null) => (url && url.startsWith('https://') ? url : null);
const listNameFor = (name: string) => t('list.defaultName', { name }).slice(0, 100);

export function inviteUrl(id: string): string {
	return `${location.origin}/invite/${id}`;
}

export function isUsable(invite: Invite, now = new Date()): boolean {
	return !invite.revoked && invite.expiresAt > now;
}

function toInvite(id: string, data: Record<string, unknown>): Invite {
	return {
		...(data as Omit<Invite, 'id' | 'expiresAt'>),
		id,
		expiresAt: (data.expiresAt as Timestamp).toDate()
	};
}

/** Create a group with yourself as admin, in your own household. Returns the group id. */
export async function createGroup(me: Me, name: string, description: string): Promise<string> {
	const groupRef = doc(collection(db, 'groups'));
	const memberRef = doc(collection(groupRef, 'members'));
	const householdRef = doc(collection(groupRef, 'households'));
	const batch = writeBatch(db);
	batch.set(groupRef, {
		name: name.trim(),
		description: description.trim(),
		accounts: { [me.uid]: memberRef.id },
		createdBy: me.uid,
		createdAt: serverTimestamp()
	});
	batch.set(memberRef, {
		displayName: me.displayName,
		photoUrl: httpsOrNull(me.photoUrl),
		role: 'admin',
		householdId: householdRef.id,
		uid: me.uid,
		inviteId: null
	});
	batch.set(householdRef, {
		name: me.displayName,
		listName: listNameFor(me.displayName),
		memberIds: [memberRef.id]
	});
	await batch.commit();
	return groupRef.id;
}

export async function updateGroup(gid: string, name: string, description: string) {
	await updateDoc(doc(db, 'groups', gid), { name: name.trim(), description: description.trim() });
}

export async function createInvite(
	gid: string,
	groupName: string,
	me: Me,
	member: { id: string; displayName: string } | null = null
): Promise<string> {
	const ref = doc(collection(db, 'invites'));
	await setDoc(ref, {
		groupId: gid,
		groupName,
		memberId: member?.id ?? null,
		memberName: member?.displayName ?? null,
		createdBy: me.uid,
		createdByName: me.displayName,
		createdAt: serverTimestamp(),
		expiresAt: Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86_400_000),
		revoked: false
	});
	return ref.id;
}

export function revokeInvite(id: string) {
	return updateDoc(doc(db, 'invites', id), { revoked: true });
}

/** Active (not revoked, not expired) invites of a group. Admins only. */
export function watchInvites(
	gid: string,
	next: (invites: Invite[]) => void,
	onError?: (message: string) => void
): Unsubscribe {
	return onSnapshot(
		query(collection(db, 'invites'), where('groupId', '==', gid)),
		(s) =>
			next(
				s.docs
					.map((d) => toInvite(d.id, d.data()))
					.filter((i) => isUsable(i))
					.sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())
			),
		(err) => {
			console.error('Could not load invites', err);
			onError?.(t('load.invites'));
		}
	);
}

export async function getInvite(id: string): Promise<Invite | null> {
	const snap = await getDoc(doc(db, 'invites', id));
	return snap.exists() ? toInvite(snap.id, snap.data()) : null;
}

/** Join a group as a new member with your own household. */
export async function joinWithInvite(invite: Invite, me: Me): Promise<void> {
	const groupRef = doc(db, 'groups', invite.groupId);
	const memberRef = doc(collection(groupRef, 'members'));
	const householdRef = doc(collection(groupRef, 'households'));
	const batch = writeBatch(db);
	batch.set(householdRef, {
		name: me.displayName,
		listName: listNameFor(me.displayName),
		memberIds: [memberRef.id]
	});
	batch.set(memberRef, {
		displayName: me.displayName,
		photoUrl: httpsOrNull(me.photoUrl),
		role: 'member',
		householdId: householdRef.id,
		uid: me.uid,
		inviteId: invite.id
	});
	batch.update(groupRef, { [`accounts.${me.uid}`]: memberRef.id });
	await batch.commit();
}

/** Become the (unlinked) member a claim link was made for. */
export async function claimWithInvite(invite: Invite, uid: string): Promise<void> {
	if (!invite.memberId) throw new Error(t('invite.notPersonal'));
	const groupRef = doc(db, 'groups', invite.groupId);
	const batch = writeBatch(db);
	batch.update(doc(groupRef, 'members', invite.memberId), {
		uid,
		inviteId: invite.id,
		claimed: true
	});
	batch.update(groupRef, { [`accounts.${uid}`]: invite.memberId });
	await batch.commit();
}

/** Group ids you're in, to tell "already a member" apart before trying to join. */
export async function isMemberOf(gid: string, uid: string): Promise<boolean> {
	try {
		const snap = await getDoc(doc(db, 'groups', gid));
		return snap.exists() && uid in ((snap.data().accounts as Record<string, string>) ?? {});
	} catch {
		return false; // not readable = not a member
	}
}
