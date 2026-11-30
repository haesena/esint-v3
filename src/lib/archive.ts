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
import { POEM_LANGUAGES, type PoemLanguage } from './language';
import type { ArchivePoem, Group, Member } from './model';

const archiveOf = (gid: string) => collection(db, 'groups', gid, 'archivePoems');

function toArchivePoem(gid: string, id: string, d: DocumentData): ArchivePoem {
	const language = POEM_LANGUAGES.find((l) => l === d.language) ?? null;
	return {
		id,
		groupId: gid,
		year: Number(d.year ?? 0),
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
	year: number;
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

/** Add (id null) or change a poem typed in by hand; returns its id. */
export async function saveArchivePoem(
	gid: string,
	id: string | null,
	uid: string,
	f: ArchiveFields,
	before?: { addedBy: string }
): Promise<string> {
	const ref = id ? doc(archiveOf(gid), id) : doc(archiveOf(gid));
	const data = {
		year: Math.round(f.year),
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
	if (id && before) {
		// createdAt stays as it was: merge leaves it alone.
		await setDoc(ref, { ...data, addedBy: before.addedBy }, { merge: true });
	} else {
		await setDoc(ref, { ...data, addedBy: uid, createdAt: serverTimestamp() });
	}
	return ref.id;
}

export function deleteArchivePoem(gid: string, id: string) {
	return deleteDoc(doc(archiveOf(gid), id));
}

/** Admins: put this year's finished poems in the archive, or take them out again (undo). */
export async function archiveEventPoems(gid: string, undo = false) {
	const call = httpsCallable<object, { archived: number; removed: number }>(
		functions,
		'archivePoems'
	);
	return (await call({ groupId: gid, undo })).data;
}

/** Longest side of the photo sent to be read: enough for printed text, small to send. */
const MAX_SIDE = 2000;

/** Shrink a photo and turn it into a base64 JPEG. */
async function photoToJpeg(file: File): Promise<string> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
	if (!blob) throw new Error('photo');
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

/** Photo of a printed poem → its text (Claude Haiku reads it; the photo is not stored). */
export async function transcribePoem(gid: string, file: File) {
	const image = await photoToJpeg(file);
	const call = httpsCallable<object, { title: string; text: string }>(functions, 'transcribePoem', {
		timeout: 120_000
	});
	return (await call({ groupId: gid, image, mediaType: 'image/jpeg' })).data;
}
