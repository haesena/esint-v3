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
import { deleteObject, getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, functions, storage } from './firebase';
import { POEM_LANGUAGES, type PoemLanguage } from './language';
import type { ArchivePoem, Group, Member } from './model';

const archiveOf = (gid: string) => collection(db, 'groups', gid, 'archivePoems');

function toOriginal(o: unknown): ArchivePoem['original'] {
	const x = (o ?? {}) as { path?: unknown; contentType?: unknown };
	if (typeof x.path !== 'string') return null;
	return {
		path: x.path,
		contentType: x.contentType === 'application/pdf' ? 'application/pdf' : 'image/jpeg'
	};
}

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
		original: toOriginal(d.original),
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

/** Longest side of a photo: enough to read printed text (and see the layout), small to send. */
const MAX_SIDE = 2000;
/** PDFs are sent and stored as they are; bigger ones are refused. */
export const MAX_PDF_BYTES = 6 * 1024 * 1024;

/** A scanned poem, ready to be read and stored: a resized JPEG photo or a PDF. */
export interface Scan {
	blob: Blob;
	contentType: 'image/jpeg' | 'application/pdf';
	base64: string;
}

async function toBase64(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

/** Shrink a photo to a JPEG. */
async function photoToJpeg(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
	if (!blob) throw new Error('photo');
	return blob;
}

/** Photo or PDF chosen by the user → a scan. Throws Error('too-big') for a PDF over 6 MB. */
export async function prepareScan(file: File): Promise<Scan> {
	if (file.type === 'application/pdf') {
		if (file.size > MAX_PDF_BYTES) throw new Error('too-big');
		return { blob: file, contentType: 'application/pdf', base64: await toBase64(file) };
	}
	const blob = await photoToJpeg(file);
	return { blob, contentType: 'image/jpeg', base64: await toBase64(blob) };
}

/** Scan of a printed poem → its text (Claude Haiku reads it). */
export async function readScan(gid: string, scan: Scan) {
	const call = httpsCallable<object, { title: string; text: string }>(functions, 'transcribePoem', {
		timeout: 120_000
	});
	return (await call({ groupId: gid, image: scan.base64, mediaType: scan.contentType })).data;
}

/** Photo or PDF → text, without keeping the file (the poem editor). */
export async function transcribePoem(gid: string, file: File) {
	return readScan(gid, await prepareScan(file));
}

/** Store the scan with the archive poem, to see the original layout later. */
export async function uploadScan(gid: string, poemId: string, scan: Scan) {
	const path = `groups/${gid}/archive/${poemId}/original.${scan.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;
	await uploadBytes(storageRef(storage, path), scan.blob, { contentType: scan.contentType });
	return { path, contentType: scan.contentType };
}

/** Remove a stored scan (replaced by a scan of another type, or its poem deleted). */
export const deleteScan = (path: string) =>
	deleteObject(storageRef(storage, path)).catch((e: unknown) =>
		console.error('Scan not deleted', e)
	);

/** Link to open the stored scan. */
export const scanUrl = (path: string) => getDownloadURL(storageRef(storage, path));
