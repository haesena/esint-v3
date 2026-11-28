import { FunctionsError, httpsCallable } from 'firebase/functions';
import { doc, updateDoc } from 'firebase/firestore';
import { db, functions } from './firebase';
import { t, type MessageKey } from './i18n/index.svelte';

/** Calls to the household Cloud Functions (functions/src/households.ts). */

const ERROR_KEYS: Record<string, MessageKey> = {
	'invite-not-found': 'invite.notFound',
	'invite-expired': 'household.error.inviteExpired',
	'household-not-found': 'household.error.gone',
	'not-a-member': 'household.error.notMember',
	'not-in-your-household': 'household.error.notYours',
	'last-member': 'household.error.lastMember',
	'group-not-found': 'group.notFound'
};

/** User-facing message for a failed household call, in the current language. */
export function householdErrorMessage(error: unknown): string {
	if (error instanceof FunctionsError && error.message in ERROR_KEYS)
		return t(ERROR_KEYS[error.message]);
	if (error instanceof FunctionsError && error.code === 'functions/unavailable')
		return t('load.offline');
	return t('authError.generic');
}

export async function createHouseholdInvite(groupId: string): Promise<string> {
	const call = httpsCallable<{ groupId: string }, { inviteId: string }>(
		functions,
		'createHouseholdInvite'
	);
	return (await call({ groupId })).data.inviteId;
}

export interface JoinResult {
	status: 'joined' | 'already';
	groupId: string;
	householdId: string;
	movedWishes?: number;
	removedSpoilers?: number;
}

export async function joinHousehold(
	inviteId: string,
	profile: { displayName: string; photoUrl: string | null }
): Promise<JoinResult> {
	const call = httpsCallable<object, JoinResult>(functions, 'joinHousehold');
	return (await call({ inviteId, profile })).data;
}

/** Rename your (shared) list. */
export function renameList(groupId: string, householdId: string, listName: string) {
	return updateDoc(doc(db, 'groups', groupId, 'households', householdId), {
		listName: listName.trim().slice(0, 100)
	});
}

/** Leave the group (Cloud Function `leaveGroup`, functions/src/groups.ts). */
export async function leaveGroup(groupId: string) {
	const call = httpsCallable<object, { status: 'left' | 'deleted' }>(functions, 'leaveGroup');
	return (await call({ groupId })).data;
}

/** Leave your shared list (no memberId) or remove someone from it. */
export async function leaveHousehold(groupId: string, listName: string, memberId?: string) {
	const call = httpsCallable<object, { householdId: string }>(functions, 'leaveHousehold');
	return (await call({ groupId, memberId, listName })).data;
}
