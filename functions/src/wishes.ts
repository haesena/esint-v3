/**
 * Firestore trigger on wishes: keeps the edit history (as eSint v2 did) and fills link previews.
 * Runs with the Admin SDK; the app itself may not write `preview` or `history` (see rules).
 */
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { fetchPreview } from './linkPreview.js';

interface WishData {
	name?: string;
	url?: string | null;
	urlTitle?: string | null;
	preview?: unknown;
}

const changed = (a: WishData, b: WishData) =>
	a.name !== b.name ||
	(a.url ?? null) !== (b.url ?? null) ||
	(a.urlTitle ?? null) !== (b.urlTitle ?? null);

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
