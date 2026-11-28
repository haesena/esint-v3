/**
 * Pure conversion of an eSint v2 Realtime Database export into the v3 Firestore structure.
 * No I/O here, so it can be unit tested and dry-run safely. See docs §12 (Migration).
 *
 * IDs are kept wherever possible so the migration can be re-run without duplicates:
 *   group id = v2 group id, member id = v2 uid, household id = v2 wishlist id (owner uid),
 *   wish id = v2 wish id, gift id = v2 gift id, claim id = v2 wish id.
 */

// ---------- v2 input (only the fields we use; everything is optional in old data) ----------

export interface V2Data {
	users?: Record<string, V2User | undefined>;
	groups?: Record<string, V2Group | undefined>;
	wishlists?: Record<string, Record<string, V2Wishlist | undefined> | undefined>;
	takenFlag?: Record<string, Record<string, Record<string, unknown> | undefined> | undefined>;
	gifts?: Record<
		string,
		Record<string, Record<string, V2Gift | undefined> | undefined> | undefined
	>;
}

interface V2User {
	displayName?: string;
	photoUrl?: string;
	/** The user's own index of groups (v2 showed a group if it was listed here). */
	groups?: Record<string, unknown>;
}

interface V2Group {
	name?: string;
	description?: string;
	users?: Record<string, string>;
}

interface V2Wishlist {
	name?: string;
	referenceId?: string;
	sharedWith?: Record<string, unknown>;
	wishes?: Record<string, V2Wish | undefined>;
	wishHistory?: Record<string, Record<string, (V2Wish & { timestamp?: string }) | undefined>>;
}

interface V2Wish {
	name?: string;
	linkURL?: string;
	linkTitle?: string;
	userId?: string;
}

interface V2Gift {
	wish?: string;
	user?: string;
	name?: string;
	manualAdd?: boolean;
	deletedByUser?: boolean;
}

// ---------- v3 output ----------

/** A group is one Sinterklaas edition, with exactly one event (same id as v3 creates). */
export const EVENT_ID = 'sint';

export interface GroupDoc {
	name: string;
	description: string;
	/** uid → member id, for linked accounts only. Empty after migration (nobody linked yet). */
	accounts: Record<string, string>;
	legacy: true;
	currentEventId: string;
}

export interface MemberDoc {
	displayName: string;
	photoUrl: string | null;
	role: 'admin' | 'member';
	householdId: string;
	/** Linked login account; null until a superadmin links it (or the person claims it). */
	uid: string | null;
	legacyUid: string;
}

export interface HouseholdDoc {
	name: string;
	listName: string;
	memberIds: string[];
}

export interface WishDoc {
	name: string;
	url: string | null;
	urlTitle: string | null;
	createdBy: string;
}

export interface HistoryDoc {
	name: string;
	url: string | null;
	urlTitle: string | null;
	changedAt: string | null;
}

export interface EventDoc {
	title: string;
	status: 'active';
	/** Not known for v2 groups; set when planning the evening. */
	celebrationAt: null;
	legacy: true;
}

export interface GiftDoc {
	buyerHouseholdId: string;
	recipientHouseholdId: string;
	wishId: string | null;
	name: string;
	manual: boolean;
	deletedByOwner: boolean;
}

export interface ClaimDoc {
	recipientHouseholdId: string;
	wishId: string;
}

export type IssueKind =
	| 'empty-group'
	| 'missing-list'
	| 'hidden-wishes'
	| 'non-member-list'
	| 'non-member-gifts'
	| 'unknown-recipient';

/** A data problem with names, for the private report (`admin/migration-report`). */
export interface MigrationIssue {
	kind: IssueKind;
	groupId: string;
	groupName: string;
	uid: string | null;
	userName: string | null;
	/** Number of wishes or gifts involved. */
	count: number;
	/** Whether the group is still in the user's own v2 group list (v2 then showed the group). */
	inOwnGroupList: boolean | null;
}

export interface GroupSummary {
	groupId: string;
	name: string;
	members: number;
	households: number;
	wishes: number;
	gifts: number;
}

export interface MigrationPlan {
	/** Firestore path → document data, in write order (parents first). */
	docs: Array<{ path: string; data: object }>;
	stats: Record<string, number>;
	/** Data problems found in v2. Only ids, never names (logs may be visible on GitHub). */
	warnings: string[];
	/** The same problems with names: only for the private report, never for logs. */
	issues: MigrationIssue[];
	groups: GroupSummary[];
}

// ---------- helpers ----------

const text = (v: unknown, max = 500): string =>
	typeof v === 'string' ? v.trim().slice(0, max) : '';
const orNull = (v: string): string | null => (v === '' ? null : v);

function httpsUrl(v: unknown): string | null {
	const s = text(v, 2048);
	return /^https:\/\//i.test(s) ? s : null;
}

function webUrl(v: unknown): string | null {
	const s = text(v, 2048);
	if (!s) return null;
	return /^https?:\/\//i.test(s) ? s : `http://${s}`;
}

const entries = <T>(o: Record<string, T | undefined> | undefined): Array<[string, T]> =>
	Object.entries(o ?? {}).filter((e): e is [string, T] => e[1] !== undefined && e[1] !== null);

// ---------- transform ----------

export function transformV2(v2: V2Data): MigrationPlan {
	const docs: MigrationPlan['docs'] = [];
	const warnings: string[] = [];
	const issues: MigrationIssue[] = [];
	const groups: GroupSummary[] = [];
	const userName = (uid: string) => text(v2.users?.[uid]?.displayName, 50) || null;
	const inOwnGroupList = (uid: string, gid: string) => v2.users?.[uid]?.groups?.[gid] != null;
	const stats: Record<string, number> = {
		groups: 0,
		members: 0,
		households: 0,
		sharedHouseholds: 0,
		wishes: 0,
		historyEntries: 0,
		gifts: 0,
		claims: 0
	};

	for (const [gid, group] of entries(v2.groups)) {
		const groupName = text(group.name, 100) || 'Groep zonder naam';
		const issue = (kind: IssueKind, warning: string, uid: string | null = null, count = 0) => {
			warnings.push(`group ${gid}: ${warning}`);
			issues.push({
				kind,
				groupId: gid,
				groupName,
				uid,
				userName: uid ? userName(uid) : null,
				count,
				inOwnGroupList: uid ? inOwnGroupList(uid, gid) : null
			});
		};
		const memberRoles = entries(group.users);
		if (memberRoles.length === 0) {
			issue('empty-group', 'has no members, skipped');
			continue;
		}
		const summary: GroupSummary = {
			groupId: gid,
			name: groupName,
			members: memberRoles.length,
			households: 0,
			wishes: 0,
			gifts: 0
		};
		groups.push(summary);
		const memberIds = new Set(memberRoles.map(([uid]) => uid));
		const lists = v2.wishlists?.[gid] ?? {};

		// --- households: one per real wishlist; co-owners (referenceId) join it ---
		const householdOf = new Map<string, string>();
		for (const uid of memberIds) {
			const ref = text(lists[uid]?.referenceId);
			if (ref && memberIds.has(ref) && !text(lists[ref]?.referenceId)) {
				householdOf.set(uid, ref);
			} else {
				if (ref)
					issue('missing-list', `member ${uid} points to missing list ${ref}, own household`, uid);
				householdOf.set(uid, uid);
			}
		}
		const households = new Map<string, string[]>();
		for (const [uid, hid] of householdOf) {
			households.set(hid, [...(households.get(hid) ?? []), uid]);
		}
		// Owner first, then co-owners.
		for (const [hid, ids] of households) {
			households.set(hid, [hid, ...ids.filter((id) => id !== hid).sort()]);
		}

		const nameOf = (uid: string) => text(v2.users?.[uid]?.displayName, 50) || 'Onbekend';

		docs.push({
			path: `groups/${gid}`,
			data: {
				name: groupName,
				description: text(group.description, 500),
				accounts: {},
				legacy: true,
				currentEventId: EVENT_ID
			} satisfies GroupDoc
		});
		stats.groups++;

		for (const [uid, role] of memberRoles) {
			docs.push({
				path: `groups/${gid}/members/${uid}`,
				data: {
					displayName: nameOf(uid),
					photoUrl: httpsUrl(v2.users?.[uid]?.photoUrl),
					role: role === 'creator' ? 'admin' : 'member',
					householdId: householdOf.get(uid) ?? uid,
					uid: null,
					legacyUid: uid
				} satisfies MemberDoc
			});
			stats.members++;
		}

		for (const [hid, ids] of households) {
			const names = ids.map(nameOf);
			const name =
				names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
			docs.push({
				path: `groups/${gid}/households/${hid}`,
				data: {
					name,
					listName: text(lists[hid]?.name, 100) || `Verlanglijst van ${name}`,
					memberIds: ids
				} satisfies HouseholdDoc
			});
			stats.households++;
			summary.households++;
			if (ids.length > 1) stats.sharedHouseholds++;

			const list = lists[hid];
			for (const [wid, wish] of entries(list?.wishes)) {
				const createdBy = wish.userId && memberIds.has(wish.userId) ? wish.userId : hid;
				docs.push({
					path: `groups/${gid}/households/${hid}/wishes/${wid}`,
					data: {
						name: text(wish.name) || '(zonder naam)',
						url: webUrl(wish.linkURL),
						urlTitle: orNull(text(wish.linkTitle, 200)),
						createdBy
					} satisfies WishDoc
				});
				stats.wishes++;
				summary.wishes++;
				for (const [hEntryId, h] of entries(list?.wishHistory?.[wid])) {
					docs.push({
						path: `groups/${gid}/households/${hid}/wishes/${wid}/history/${hEntryId}`,
						data: {
							name: text(h.name) || '(zonder naam)',
							url: webUrl(h.linkURL),
							urlTitle: orNull(text(h.linkTitle, 200)),
							changedAt: orNull(text(h.timestamp, 40))
						} satisfies HistoryDoc
					});
					stats.historyEntries++;
				}
			}
		}

		for (const [uid, list] of entries(lists)) {
			const wishCount = entries(list.wishes).length;
			if (!memberIds.has(uid)) {
				issue(
					'non-member-list',
					`wishlist of non-member ${uid} (${wishCount} wishes) not migrated`,
					uid,
					wishCount
				);
			} else if (householdOf.get(uid) !== uid && wishCount > 0) {
				// Wishes left behind when this member joined someone else's list: not visible in v2.
				issue(
					'hidden-wishes',
					`${wishCount} hidden wish(es) on joined list of ${uid} not migrated`,
					uid,
					wishCount
				);
			}
		}

		// --- the group's event with gifts (buyer side) and claims (taken flags) ---
		const giftsOfGroup = v2.gifts?.[gid];
		const flagsOfGroup = v2.takenFlag?.[gid];
		const eventPath = `groups/${gid}/events/${EVENT_ID}`;
		docs.push({
			path: eventPath,
			data: {
				title: 'Sinterklaas',
				status: 'active',
				celebrationAt: null,
				legacy: true
			} satisfies EventDoc
		});
		// A gift for a wish gets the wish id as id (as in v3), so it can be untaken in the app.
		// Bought twice: the second keeps its v2 id and is no longer tied to the wish.
		const giftIdsUsed = new Set<string>();

		for (const [buyer, gifts] of entries(giftsOfGroup)) {
			const buyerHousehold = householdOf.get(buyer);
			if (!buyerHousehold) {
				const n = entries(gifts).length;
				issue('non-member-gifts', `${n} gift(s) of non-member ${buyer} not migrated`, buyer, n);
				continue;
			}
			for (const [giftId, gift] of entries(gifts)) {
				const recipient = gift.user ? householdOf.get(gift.user) : undefined;
				if (!recipient) {
					issue(
						'unknown-recipient',
						`gift ${giftId} has unknown recipient, not migrated`,
						gift.user ?? null,
						1
					);
					continue;
				}
				const linked =
					gift.wish && !gift.deletedByUser && lists[recipient]?.wishes?.[gift.wish]
						? gift.wish
						: null;
				const wishName = linked ? text(lists[recipient]?.wishes?.[linked]?.name) : '';
				const wishId = linked && !giftIdsUsed.has(linked) ? linked : null;
				const id = wishId ?? giftId;
				giftIdsUsed.add(id);
				docs.push({
					path: `${eventPath}/gifts/${id}`,
					data: {
						buyerHouseholdId: buyerHousehold,
						recipientHouseholdId: recipient,
						wishId,
						name: text(gift.name) || wishName || '(wens verwijderd)',
						manual: gift.manualAdd === true,
						deletedByOwner: gift.deletedByUser === true
					} satisfies GiftDoc
				});
				stats.gifts++;
				summary.gifts++;
			}
		}

		for (const [listOwner, flags] of entries(flagsOfGroup)) {
			const recipient = householdOf.get(listOwner);
			if (!recipient) continue;
			for (const [wid] of entries(flags)) {
				if (!lists[recipient]?.wishes?.[wid]) continue; // flag for a wish that no longer exists
				docs.push({
					path: `${eventPath}/claims/${wid}`,
					data: { recipientHouseholdId: recipient, wishId: wid } satisfies ClaimDoc
				});
				stats.claims++;
			}
		}
	}

	return { docs, stats, warnings, issues, groups };
}
