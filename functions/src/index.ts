import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import * as households from './households.js';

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
