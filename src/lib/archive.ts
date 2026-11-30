/**
 * Poem archive (groups/{gid}/archivePoems): poems of earlier years typed in by hand, and this
 * year's poems once an admin put them in the archive (Cloud Function archivePoems). Everyone in
 * the group reads them; admins and the members they chose (group.archivists) type them in.
 */
import {
	collection,
	deleteDoc,
	doc,
	onSnapshot,
	serverTimestamp,
	setDoc,
	type DocumentData,
	type Unsubscribe
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { deleteScan, parseOriginal } from './scans';
import { POEM_LANGUAGES, type PoemLanguage } from './language';
import type { ArchivePoem, Group, Member } from './model';

const archiveOf = (gid: string) => collection(db, 'groups', gid, 'archivePoems');

function toArchivePoem(gid: string, id: string, d: DocumentData): ArchivePoem {
	const language = POEM_LANGUAGES.find((l) => l === d.language) ?? null;
	return {
		id,
		groupId: gid,
		forWhom: String(d.forWhom ?? ''),
		from: String(d.from ?? ''),
		title: String(d.title ?? ''),
		text: String(d.text ?? ''),
		giftName: typeof d.giftName === 'string' ? d.giftName : null,
		giftId: typeof d.giftId === 'string' ? d.giftId : null,
		memberId: typeof d.memberId === 'string' ? d.memberId : null,
		recipientHouseholdId:
			typeof d.recipientHouseholdId === 'string' ? d.recipientHouseholdId : null,
		language,
		original: parseOriginal(d.original),
		sourceEventId: typeof d.sourceEventId === 'string' ? d.sourceEventId : null,
		addedBy: String(d.addedBy ?? '')
	};
}

export function watchArchive(
	gid: string,
	next: (p: ArchivePoem[]) => void,
	onError?: (e: unknown) => void
): Unsubscribe {
	return onSnapshot(
		archiveOf(gid),
		(s) => next(s.docs.map((d) => toArchivePoem(gid, d.id, d.data()))),
		onError
	);
}

export function watchArchivePoem(
	gid: string,
	id: string,
	next: (p: ArchivePoem | null) => void,
	onError?: (e: unknown) => void
): Unsubscribe {
	return onSnapshot(
		doc(archiveOf(gid), id),
		(s) => next(s.exists() ? toArchivePoem(gid, s.id, s.data()) : null),
		onError
	);
}

/** May this member type in old poems? Admins always; others when the admin chose them. */
export const canArchive = (group: Group | null | undefined, me: Member | undefined) =>
	!!group && !!me && (me.role === 'admin' || (group.archivists ?? []).includes(me.id));

export interface ArchiveFields {
	forWhom: string;
	from: string;
	title: string;
	text: string;
	language: PoemLanguage | null;
	/** Optional links: the person (member) and household it was for, and the gift. */
	memberId: string | null;
	recipientHouseholdId: string | null;
	giftId: string | null;
	giftName: string;
}

/** Id for a new archive poem (known before saving, so its scan can be stored first). */
export const newArchiveId = (gid: string) => doc(archiveOf(gid)).id;

/** Add (before = undefined) or change a poem typed in by hand. */
export async function saveArchivePoem(
	gid: string,
	id: string,
	uid: string,
	f: ArchiveFields,
	before?: { addedBy: string },
	original?: ArchivePoem['original']
): Promise<string> {
	const ref = doc(archiveOf(gid), id);
	const data = {
		...(original !== undefined ? { original } : {}),
		forWhom: f.forWhom.trim().slice(0, 60),
		from: f.from.trim().slice(0, 60),
		title: f.title.trim().slice(0, 200),
		text: f.text.replace(/\s+$/, '').slice(0, 20000),
		giftName: f.giftName.trim().slice(0, 200) || null,
		giftId: f.giftId,
		memberId: f.memberId,
		recipientHouseholdId: f.recipientHouseholdId,
		language: f.language,
		updatedAt: serverTimestamp()
	};
	if (before) {
		// createdAt stays as it was: merge leaves it alone.
		await setDoc(ref, { ...data, addedBy: before.addedBy }, { merge: true });
	} else {
		await setDoc(ref, { ...data, addedBy: uid, createdAt: serverTimestamp() });
	}
	return ref.id;
}

export async function deleteArchivePoem(gid: string, poem: ArchivePoem) {
	await deleteDoc(doc(archiveOf(gid), poem.id));
	if (poem.original) await deleteScan(poem.original.path);
}

/** Admins: put this year's finished poems in the archive, or take them out again (undo). */
export async function archiveEventPoems(gid: string, undo = false) {
	const call = httpsCallable<object, { archived: number; removed: number }>(
		functions,
		'archivePoems'
	);
	return (await call({ groupId: gid, undo })).data;
}
