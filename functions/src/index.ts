import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as events from './events.js';
import * as households from './households.js';
import { onWishWritten, syncGiftsWithWish } from './wishes.js';

initializeApp();
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });
const db = getFirestore();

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

/** Edit history + link previews for wishes. */
export const wishWritten = onDocumentWritten(
	{ document: 'groups/{gid}/households/{hid}/wishes/{wid}', timeoutSeconds: 30 },
	async (event) => {
		const change = event.data;
		if (!change) return;
		await syncGiftsWithWish(db, event.params, change.before.data(), change.after.data());
		await onWishWritten(change.after.ref, change.before.data(), change.after.data(), {
			// The emulator tests serve pages from localhost.
			allowPrivate: process.env.FUNCTIONS_EMULATOR === 'true'
		});
	}
);

export const ensureCurrentEvent = onCall<Record<string, unknown>>((request) =>
	events.ensureCurrentEvent(db, uidOf(request), request.data ?? {})
);
