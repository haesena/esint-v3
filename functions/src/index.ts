import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as events from './events.js';
import * as households from './households.js';
import * as groups from './groups.js';
import * as archive from './archive.js';
import * as hints from './hints.js';
import { defineSecret } from 'firebase-functions/params';
import { changed, onWishWritten, syncGiftsWithWish } from './wishes.js';
import { notifyBuyers, notifyGiftsRevealed, notifyNewWish, type Sender } from './notifications.js';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';

initializeApp();
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });
const db = getFirestore();

/** FCM; not available in the emulator, there it only logs. */
const sendPush: Sender = async (messages) => {
	if (process.env.FUNCTIONS_EMULATOR === 'true') {
		console.log(`(emulator) would send ${messages.length} notification(s)`);
		return { errors: messages.map(() => undefined) };
	}
	const res = await getMessaging().sendEach(
		messages.map((m) => ({
			token: m.token,
			data: m.data,
			webpush: { headers: { Urgency: 'normal', TTL: String(24 * 3600) } }
		}))
	);
	return { errors: res.responses.map((r) => r.error?.code) };
};

function uidOf(request: CallableRequest): string {
	if (!request.auth) throw new HttpsError('unauthenticated', 'login-required');
	return request.auth.uid;
}

export const createHouseholdInvite = onCall<Record<string, unknown>>((request) =>
	households.createHouseholdInvite(db, uidOf(request), request.data ?? {})
);

export const joinHousehold = onCall<Record<string, unknown>>((request) =>
	households.joinHousehold(db, uidOf(request), request.data ?? {})
);

export const leaveHousehold = onCall<Record<string, unknown>>((request) =>
	households.leaveHousehold(db, uidOf(request), request.data ?? {})
);

/** After the evening an admin revealed the gifts: tell everyone in the group. */
export const eventUpdated = onDocumentUpdated(
	{ document: 'groups/{gid}/events/{eid}', timeoutSeconds: 60 },
	async (event) => {
		await notifyGiftsRevealed(
			db,
			sendPush,
			event.params,
			event.data?.before.data(),
			event.data?.after.data()
		).catch((err: unknown) => console.error('Reveal notification failed', err));
	}
);

/** Edit history + link previews for wishes; notification for new wishes. */
export const wishWritten = onDocumentWritten(
	{ document: 'groups/{gid}/households/{hid}/wishes/{wid}', timeoutSeconds: 30 },
	async (event) => {
		const change = event.data;
		if (!change) return;
		const before = change.before.data();
		const after = change.after.data();
		const notifyFailed = (err: unknown) => console.error('Wish notification failed', err);
		if (!before && after) {
			await notifyNewWish(db, sendPush, event.params, after).catch(notifyFailed);
		} else if (before && !after) {
			await notifyBuyers(db, sendPush, event.params, 'deleted', String(before.name ?? '')).catch(
				notifyFailed
			);
		} else if (before && after && changed(before, after)) {
			await notifyBuyers(db, sendPush, event.params, 'changed', String(after.name ?? '')).catch(
				notifyFailed
			);
		}
		await syncGiftsWithWish(db, event.params, before, after);
		await onWishWritten(change.after.ref, before, after, {
			// The emulator tests serve pages from localhost.
			allowPrivate: process.env.FUNCTIONS_EMULATOR === 'true'
		});
	}
);

export const leaveGroup = onCall<Record<string, unknown>>((request) =>
	groups.leaveGroup(db, uidOf(request), request.data ?? {})
);

/** Storage bucket with the scans of poems (named explicitly: see firebase.json). */
function scanBucket(): archive.ScanBucket {
	// The app's bucket (src/env.ts); the project's "default bucket" lookup fails for this project.
	const bucket = getStorage().bucket(`${process.env.GCLOUD_PROJECT}.firebasestorage.app`);
	return {
		copy: async (from, to) => {
			await bucket.file(from).copy(bucket.file(to));
		},
		remove: async (path) => {
			await bucket.file(path).delete({ ignoreNotFound: true });
		}
	};
}

export const archivePoems = onCall<Record<string, unknown>>((request) =>
	archive.archiveEventPoems(db, uidOf(request), request.data ?? {}, new Date(), scanBucket())
);

/** Anthropic API key for the rhyme helper (Secret Manager; set via Admin tasks). */
const anthropicKey = defineSecret('ANTHROPIC_API_KEY');

export const poemHint = onCall<Record<string, unknown>>(
	{ secrets: [anthropicKey], timeoutSeconds: 60 },
	(request) => {
		const key = anthropicKey.value();
		return hints.poemHint(
			db,
			key ? hints.anthropicAsk(key) : null,
			uidOf(request),
			request.data ?? {}
		);
	}
);

/** Photo of a printed poem → text, for typing in the archive. */
export const transcribePoem = onCall<Record<string, unknown>>(
	{ secrets: [anthropicKey], timeoutSeconds: 120, memory: '512MiB' },
	(request) => {
		const key = anthropicKey.value();
		return archive.transcribePoem(
			db,
			key ? archive.anthropicRead(key) : null,
			uidOf(request),
			request.data ?? {}
		);
	}
);

export const ensureCurrentEvent = onCall<Record<string, unknown>>((request) =>
	events.ensureCurrentEvent(db, uidOf(request), request.data ?? {})
);
