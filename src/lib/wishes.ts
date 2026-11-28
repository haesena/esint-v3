import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

export interface WishInput {
	name: string;
	url: string;
	urlTitle: string;
	/** Optional: for whom it really is (a child, one of a couple). */
	forWhom: string;
}

/** "bol.com/abc" → "https://bol.com/abc"; empty → null; anything that isn't a web link → null. */
export function normalizeUrl(input: string): string | null {
	const raw = input.trim();
	if (!raw) return null;
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
	try {
		const url = new URL(withScheme);
		if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.'))
			return null;
		return url.href.slice(0, 2048);
	} catch {
		return null;
	}
}

function clean(input: WishInput) {
	const url = normalizeUrl(input.url);
	return {
		name: input.name.trim().slice(0, 200),
		url,
		urlTitle: url ? input.urlTitle.trim().slice(0, 200) || null : null,
		forWhom: input.forWhom.trim().slice(0, 60) || null
	};
}

const wishes = (gid: string, hid: string) =>
	collection(db, 'groups', gid, 'households', hid, 'wishes');

export function addWish(gid: string, hid: string, memberId: string, input: WishInput) {
	return addDoc(wishes(gid, hid), {
		...clean(input),
		createdBy: memberId,
		createdAt: serverTimestamp(),
		updatedAt: serverTimestamp()
	});
}

export function updateWish(gid: string, hid: string, wid: string, input: WishInput) {
	return updateDoc(doc(wishes(gid, hid), wid), { ...clean(input), updatedAt: serverTimestamp() });
}

export function deleteWish(gid: string, hid: string, wid: string) {
	return deleteDoc(doc(wishes(gid, hid), wid));
}
