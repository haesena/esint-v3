import { t } from './i18n/index.svelte';
import {
	collection,
	collectionGroup,
	doc,
	getCountFromServer,
	getDoc,
	onSnapshot,
	Timestamp,
	updateDoc,
	query,
	where,
	type DocumentData,
	type QueryDocumentSnapshot,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './firebase';
import type { Gift, Group, Household, Member, SintEvent, Wish, WishVersion } from './model';

type OnError = (message: string) => void;

const withId = <T>(snap: QueryDocumentSnapshot<DocumentData>) =>
	({ id: snap.id, ...snap.data() }) as T;

const toMember = (snap: QueryDocumentSnapshot<DocumentData>): Member => ({
	...(snap.data() as Omit<Member, 'id' | 'groupId'>),
	id: snap.id,
	groupId: snap.ref.parent.parent?.id ?? ''
});

type LoadKey =
	| 'load.groups'
	| 'load.group'
	| 'load.members'
	| 'load.households'
	| 'load.wishes'
	| 'load.claims'
	| 'load.gifts'
	| 'load.event';

function report(onError: OnError | undefined, what: LoadKey) {
	return (err: unknown) => {
		console.error(`Could not load (${what})`, err);
		const code = (err as { code?: string } | null)?.code ?? '';
		const reason =
			code === 'failed-precondition'
				? t('load.missingIndex')
				: code === 'permission-denied'
					? t('load.noAccess')
					: code === 'unavailable'
						? t('load.offline')
						: '';
		onError?.(`${t(what)}${reason ? ' ' + reason : ''}`);
	};
}

/**
 * All memberships linked to this account, across groups (collection-group query; needs the
 * members.uid collection-group index from firestore.indexes.json).
 * Cached results are only shown when offline: the cache can contain stale member documents
 * (e.g. after visiting the admin pages), which made groups flash and then disappear.
 */
export function watchMyMemberships(
	uid: string,
	next: (m: Member[]) => void,
	onError?: OnError
): Unsubscribe {
	const q = query(collectionGroup(db, 'members'), where('uid', '==', uid));
	return onSnapshot(
		q,
		{ includeMetadataChanges: true },
		(s) => {
			if (s.metadata.fromCache && navigator.onLine) return;
			next(s.docs.map(toMember));
		},
		report(onError, 'load.groups')
	);
}

export function watchGroup(
	gid: string,
	next: (g: Group | null) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		doc(db, 'groups', gid),
		(s) => next(s.exists() ? ({ id: s.id, ...s.data() } as Group) : null),
		report(onError, 'load.group')
	);
}

export function watchMembers(
	gid: string,
	next: (m: Member[]) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'members'),
		(s) => next(s.docs.map(toMember)),
		report(onError, 'load.members')
	);
}

export function watchHouseholds(
	gid: string,
	next: (h: Household[]) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'households'),
		(s) => next(s.docs.map((d) => withId<Household>(d))),
		report(onError, 'load.households')
	);
}

export function watchWishes(
	gid: string,
	hid: string,
	next: (w: Wish[]) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'households', hid, 'wishes'),
		(s) => next(s.docs.map((d) => withId<Wish>(d)).sort((a, b) => a.name.localeCompare(b.name))),
		report(onError, 'load.wishes')
	);
}

export function watchHistory(
	gid: string,
	hid: string,
	wid: string,
	next: (v: WishVersion[]) => void
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'households', hid, 'wishes', wid, 'history'),
		(s) =>
			next(
				s.docs
					.map((d) => withId<WishVersion>(d))
					.sort((a, b) => (b.changedAt ?? '').localeCompare(a.changedAt ?? ''))
			)
	);
}

/**
 * Which of these wishes have older versions. One cheap count query per wish (a count costs one
 * read per 1000 entries), so the list only shows "Eerdere versies" where there is something.
 */
export async function wishesWithHistory(
	gid: string,
	hid: string,
	wishIds: string[]
): Promise<Set<string>> {
	const counts = await Promise.all(
		wishIds.map(async (wid) => {
			const snap = await getCountFromServer(
				collection(db, 'groups', gid, 'households', hid, 'wishes', wid, 'history')
			);
			return [wid, snap.data().count] as const;
		})
	);
	return new Set(counts.filter(([, n]) => n > 0).map(([wid]) => wid));
}

export function watchEvent(
	gid: string,
	eventId: string,
	next: (e: SintEvent | null) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		doc(db, 'groups', gid, 'events', eventId),
		(s) => {
			const data = s.data();
			const at = data?.celebrationAt as Timestamp | null | undefined;
			next(
				data
					? {
							id: s.id,
							title: String(data.title ?? ''),
							celebrationAt: at ? at.toDate() : null,
							archivedAt: (data.archivedAt as Timestamp | null | undefined)?.toDate() ?? null,
							giftsRevealed: data.giftsRevealed === true
						}
					: null
			);
		},
		report(onError, 'load.event')
	);
}

/** Admins: set the date of pakjesavond (null = not known yet). */
export function setCelebration(gid: string, eventId: string, at: Date | null) {
	return updateDoc(doc(db, 'groups', gid, 'events', eventId), {
		celebrationAt: at ? Timestamp.fromDate(at) : null
	});
}

/** Admins, after the evening: show everyone who gave what (or hide it again). */
export function setGiftsRevealed(gid: string, eventId: string, revealed: boolean) {
	return updateDoc(doc(db, 'groups', gid, 'events', eventId), { giftsRevealed: revealed });
}

/** Admins: choose who may type in poems of earlier years (member ids). */
export function setArchivists(gid: string, memberIds: string[]) {
	return updateDoc(doc(db, 'groups', gid), { archivists: memberIds });
}

/** Name of the group and whether my list is shared with others (asked before leaving). */
export async function leaveInfo(gid: string, hid: string) {
	const [g, h] = await Promise.all([
		getDoc(doc(db, 'groups', gid)),
		getDoc(doc(db, 'groups', gid, 'households', hid))
	]);
	const memberIds = (h.data()?.memberIds as string[] | undefined) ?? [];
	return { name: String(g.data()?.name ?? ''), shared: memberIds.length > 1 };
}

/** Number of wishes on a list (count query: one read per 1000 wishes). */
export async function countWishes(gid: string, hid: string): Promise<number> {
	const snap = await getCountFromServer(collection(db, 'groups', gid, 'households', hid, 'wishes'));
	return snap.data().count;
}

/** Number of gifts your household buys in this event (count query). */
export async function countOurGifts(gid: string, eventId: string, myHousehold: string) {
	const q = query(
		collection(db, 'groups', gid, 'events', eventId, 'gifts'),
		where('buyerHouseholdId', '==', myHousehold)
	);
	return (await getCountFromServer(q)).data().count;
}

/** Wish ids that are taken in this event. Only allowed for households that are not yours. */
export function watchClaims(
	gid: string,
	eventId: string,
	hid: string,
	next: (wishIds: Set<string>) => void,
	onError?: OnError
): Unsubscribe {
	const q = query(
		collection(db, 'groups', gid, 'events', eventId, 'claims'),
		where('recipientHouseholdId', '==', hid)
	);
	return onSnapshot(
		q,
		(s) => next(new Set(s.docs.map((d) => String(d.data().wishId)))),
		report(onError, 'load.claims')
	);
}

/** Gifts bought by your household in this event (shared between partners). */
/** All gifts of an event: for archivists, once pakjesavond is over (to link old poems). */
export function watchEventGifts(
	gid: string,
	eventId: string,
	next: (g: Gift[]) => void,
	onError?: OnError
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'events', eventId, 'gifts'),
		(s) => next(s.docs.map((d) => withId<Gift>(d)).sort((a, b) => a.name.localeCompare(b.name))),
		report(onError, 'load.gifts')
	);
}

export function watchOurGifts(
	gid: string,
	eventId: string,
	myHousehold: string,
	next: (g: Gift[]) => void,
	onError?: OnError
): Unsubscribe {
	const q = query(
		collection(db, 'groups', gid, 'events', eventId, 'gifts'),
		where('buyerHouseholdId', '==', myHousehold)
	);
	return onSnapshot(
		q,
		(s) => next(s.docs.map((d) => withId<Gift>(d)).sort((a, b) => a.name.localeCompare(b.name))),
		report(onError, 'load.gifts')
	);
}
