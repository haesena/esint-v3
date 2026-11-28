/**
 * Firestore trigger on wishes: keeps the edit history (as eSint v2 did) and fills link previews.
 * Runs with the Admin SDK; the app itself may not write `preview` or `history` (see rules).
 */
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { fetchPreview } from './linkPreview.js';

interface WishData {
	name?: string;
	url?: string | null;
	urlTitle?: string | null;
	forWhom?: string | null;
	preview?: unknown;
}

export const changed = (a: WishData, b: WishData) =>
	a.name !== b.name ||
	(a.url ?? null) !== (b.url ?? null) ||
	(a.urlTitle ?? null) !== (b.urlTitle ?? null) ||
	(a.forWhom ?? null) !== (b.forWhom ?? null);

export async function onWishWritten(
	ref: DocumentReference,
	before: WishData | undefined,
	after: WishData | undefined,
	opts: { allowPrivate?: boolean } = {}
): Promise<void> {
	if (!after) return; // deleted
	const updates: Record<string, unknown> = {};

	// History: store the previous version when the wish itself changed (not on our own updates
	// of preview/historyCount below, which re-trigger this function).
	if (before && changed(before, after)) {
		await ref.collection('history').add({
			name: before.name ?? '',
			url: before.url ?? null,
			urlTitle: before.urlTitle ?? null,
			forWhom: before.forWhom ?? null,
			changedAt: new Date().toISOString()
		});
		// Lets the app show "Eerdere versies" without counting the history itself.
		updates.historyCount = FieldValue.increment(1);
	}

	// Preview: new link, or a moved/migrated wish that has a link but no preview yet.
	const url = after.url ?? null;
	const urlChanged = (before?.url ?? null) !== url;
	if (!url) {
		if (after.preview !== undefined && urlChanged) updates.preview = FieldValue.delete();
	} else if (urlChanged || after.preview === undefined) {
		let preview = null;
		try {
			preview = await fetchPreview(url, opts);
		} catch (err) {
			logger.info('No link preview', {
				url,
				reason: err instanceof Error ? err.message : String(err)
			});
		}
		// Store an (empty) result as well, so we don't retry on every unrelated update.
		updates.preview = {
			title: null,
			image: null,
			siteName: null,
			...preview,
			fetchedAt: FieldValue.serverTimestamp()
		};
	}

	if (Object.keys(updates).length > 0) await ref.update(updates);
}

/**
 * Gifts and claims follow their wish (gift and claim ids = wish id):
 * - renamed wish: the buyer's gift gets the new name;
 * - deleted wish that someone had taken: the gift stays with the buyer, marked "wish deleted"
 *   (as eSint v2 did), and the claim is removed.
 */
export async function syncGiftsWithWish(
	db: Firestore,
	path: { gid: string; hid: string; wid: string },
	before: WishData | undefined,
	after: WishData | undefined
): Promise<number> {
	const nameChanged =
		before &&
		after &&
		(before.name !== after.name || (before.forWhom ?? null) !== (after.forWhom ?? null));
	const deleted = before && !after;
	if (!nameChanged && !deleted) return 0;

	const events = await db.collection(`groups/${path.gid}/events`).get();
	let touched = 0;
	for (const event of events.docs) {
		const giftRef = event.ref.collection('gifts').doc(path.wid);
		const gift = await giftRef.get();
		if (!gift.exists || gift.data()?.recipientHouseholdId !== path.hid) continue;
		if (deleted) {
			const batch = db.batch();
			batch.update(giftRef, {
				deletedByOwner: true,
				wishId: null,
				name: before?.name ?? String(gift.data()?.name ?? '')
			});
			batch.delete(event.ref.collection('claims').doc(path.wid));
			await batch.commit();
		} else {
			await giftRef.update({ name: after?.name ?? '', forWhom: after?.forWhom ?? null });
		}
		touched++;
	}
	return touched;
}
