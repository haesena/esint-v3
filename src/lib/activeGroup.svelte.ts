/**
 * The active group: chosen with "Maak actief" (users/{uid}.activeGroupId), else the first group.
 * The start page and the bottom navigation (lists, gifts, poems) all use this group.
 */
import { watchMyMemberships } from './groups';
import type { Member } from './model';
import { setActiveGroup } from './profile';
import { session } from './session.svelte';

class ActiveGroup {
	/** All my memberships (null while loading). */
	memberships = $state<Member[] | null>(null);
	error = $state('');

	/**
	 * Groups and profile are both loaded. Until then the active group is unknown: picking the
	 * first group too early made the start page jump to another group after a refresh.
	 */
	get ready(): boolean {
		return this.memberships !== null && (session.profile !== null || !!session.profileError);
	}

	/** My membership in the active group. */
	get member(): Member | undefined {
		const all = this.memberships;
		if (!this.ready || !all?.length) return undefined;
		return all.find((m) => m.groupId === session.profile?.activeGroupId) ?? all[0];
	}

	get groupId(): string | null {
		return this.member?.groupId ?? null;
	}
}

export const activeGroup = new ActiveGroup();

/** Keep the memberships up to date for the logged-in account (called from the layout). */
export function watchActiveGroup(uid: string): () => void {
	activeGroup.memberships = null;
	return watchMyMemberships(
		uid,
		(m) => (activeGroup.memberships = m),
		(e) => (activeGroup.error = e)
	);
}

export function makeActive(groupId: string) {
	const uid = session.user?.uid;
	return uid ? setActiveGroup(uid, groupId) : Promise.resolve();
}
