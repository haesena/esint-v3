/**
 * Scans of printed poems (photo or PDF): read into text by Claude Haiku (transcribePoem) and kept
 * in Firebase Storage next to the poem, to see the original layout later.
 */
import { httpsCallable } from 'firebase/functions';
import { deleteObject, getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { functions, storage } from './firebase';

/** A stored scan, as saved on the poem (`original`). */
export interface Original {
	path: string;
	contentType: 'image/jpeg' | 'application/pdf';
}

export function parseOriginal(o: unknown): Original | null {
	const x = (o ?? {}) as { path?: unknown; contentType?: unknown };
	if (typeof x.path !== 'string') return null;
	return {
		path: x.path,
		contentType: x.contentType === 'application/pdf' ? 'application/pdf' : 'image/jpeg'
	};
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

/**
 * Store the scan with its poem (folder: groups/{gid}/archive/{id} for the archive,
 * groups/{gid}/events/{eid}/poems|secretPoems/{id} for this year's poems).
 */
export async function uploadScan(folder: string, scan: Scan): Promise<Original> {
	const path = `${folder}/original.${scan.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;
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
