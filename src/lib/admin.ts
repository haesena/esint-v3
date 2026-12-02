import { t } from './i18n/index.svelte';
import {
	collection,
	collectionGroup,
	deleteField,
	doc,
	getDoc,
	getDocs,
	writeBatch
} from 'firebase/firestore';
import { db } from './firebase';
import type { Account, Group, Household, Member } from './model';

/** One v2 person, who can be a member of several groups (same legacy uid in each). */
export interface LegacyPerson {
	legacyUid: string;
	displayName: string;
	photoUrl: string | null;
	members: Member[];
	groupNames: string[];
	/** Account linked to (all of) this person's memberships, if any. */
	linkedUid: string | null;
}

export async function loadLinkData(): Promise<{
	people: LegacyPerson[];
	accounts: (Account & { email: string | null })[];
}> {
	const [memberSnap, groupSnap, userSnap] = await Promise.all([
		getDocs(collectionGroup(db, 'members')),
		getDocs(collection(db, 'groups')),
		getDocs(collection(db, 'users'))
	]);

	const groupNames = new Map(groupSnap.docs.map((g) => [g.id, String(g.data().name ?? g.id)]));
	const byPerson = new Map<string, LegacyPerson>();
	for (const snap of memberSnap.docs) {
		const m: Member = {
			...(snap.data() as Omit<Member, 'id' | 'groupId'>),
			id: snap.id,
			groupId: snap.ref.parent.parent?.id ?? ''
		};
		const key = m.legacyUid ?? `${m.groupId}/${m.id}`;
		const person = byPerson.get(key) ?? {
			legacyUid: key,
			displayName: m.displayName,
			photoUrl: m.photoUrl,
			members: [],
			groupNames: [],
			linkedUid: null
		};
		person.members.push(m);
		person.groupNames.push(groupNames.get(m.groupId) ?? m.groupId);
		person.linkedUid = person.linkedUid ?? m.uid;
		person.photoUrl = person.photoUrl ?? m.photoUrl;
		byPerson.set(key, person);
	}

	const accounts = await Promise.all(
		userSnap.docs.map(async (u) => {
			const priv = await getDoc(doc(db, 'users', u.id, 'private', 'account')).catch(() => null);
			const email: unknown = priv?.data()?.email;
			return {
				uid: u.id,
				displayName: String(u.data().displayName ?? ''),
				photoUrl: (u.data().photoUrl as string | null) ?? null,
				email: typeof email === 'string' ? email : null
			};
		})
	);

	return {
		people: [...byPerson.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)),
		accounts: accounts.sort((a, b) => a.displayName.localeCompare(b.displayName))
	};
}

/**
 * Link every membership of a v2 person to a login account, in one atomic batch.
 * Fails (and changes nothing) if the account is already linked to someone else in one of the groups.
 */
export async function linkPerson(
	person: LegacyPerson,
	uid: string,
	groupAccounts: Map<string, Record<string, string>>
) {
	for (const m of person.members) {
		const current = groupAccounts.get(m.groupId)?.[uid];
		if (current && current !== m.id) {
			throw new Error(t('admin.alreadyLinked'));
		}
	}
	const batch = writeBatch(db);
	for (const m of person.members) {
		if (m.uid && m.uid !== uid)
			batch.update(doc(db, 'groups', m.groupId), { [`accounts.${m.uid}`]: deleteField() });
		batch.update(doc(db, 'groups', m.groupId, 'members', m.id), { uid });
		batch.update(doc(db, 'groups', m.groupId), { [`accounts.${uid}`]: m.id });
	}
	await batch.commit();
}

export async function unlinkPerson(person: LegacyPerson) {
	const batch = writeBatch(db);
	for (const m of person.members) {
		if (!m.uid) continue;
		batch.update(doc(db, 'groups', m.groupId, 'members', m.id), { uid: null });
		batch.update(doc(db, 'groups', m.groupId), { [`accounts.${m.uid}`]: deleteField() });
	}
	await batch.commit();
}

export async function loadGroupAccounts(): Promise<Map<string, Record<string, string>>> {
	const snap = await getDocs(collection(db, 'groups'));
	return new Map(snap.docs.map((g) => [g.id, (g.data().accounts ?? {}) as Record<string, string>]));
}

// ---------- Overview for the superadmin (no wishes, gifts or claims) ----------

export interface AdminAccount extends Account {
	email: string | null;
	memberships: { groupId: string; groupName: string; memberName: string }[];
}

export interface AdminGroup extends Group {
	members: Member[];
}

function toMember(snap: {
	id: string;
	data(): unknown;
	ref: { parent: { parent: { id: string } | null } };
}): Member {
	return {
		...(snap.data() as Omit<Member, 'id' | 'groupId'>),
		id: snap.id,
		groupId: snap.ref.parent.parent?.id ?? ''
	};
}

export async function loadOverview(): Promise<{ accounts: AdminAccount[]; groups: AdminGroup[] }> {
	const [memberSnap, groupSnap, userSnap] = await Promise.all([
		getDocs(collectionGroup(db, 'members')),
		getDocs(collection(db, 'groups')),
		getDocs(collection(db, 'users'))
	]);
	const members = memberSnap.docs.map(toMember);
	const groups: AdminGroup[] = groupSnap.docs
		.map((g) => ({
			...(g.data() as Omit<Group, 'id'>),
			id: g.id,
			members: members.filter((m) => m.groupId === g.id)
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
	const groupName = new Map(groups.map((g) => [g.id, g.name]));

	const accounts = await Promise.all(
		userSnap.docs.map(async (u): Promise<AdminAccount> => {
			const priv = await getDoc(doc(db, 'users', u.id, 'private', 'account')).catch(() => null);
			const email: unknown = priv?.data()?.email;
			return {
				uid: u.id,
				displayName: String(u.data().displayName ?? ''),
				photoUrl: (u.data().photoUrl as string | null) ?? null,
				email: typeof email === 'string' ? email : null,
				memberships: members
					.filter((m) => m.uid === u.id)
					.map((m) => ({
						groupId: m.groupId,
						groupName: groupName.get(m.groupId) ?? m.groupId,
						memberName: m.displayName
					}))
			};
		})
	);
	accounts.sort((a, b) => a.displayName.localeCompare(b.displayName));
	return { accounts, groups };
}

export async function loadHouseholds(gid: string): Promise<Household[]> {
	const snap = await getDocs(collection(db, 'groups', gid, 'households'));
	return snap.docs
		.map((d) => ({ ...(d.data() as Omit<Household, 'id'>), id: d.id }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Migration report (written by scripts/migrate/run.ts) ----------

export interface MigrationIssue {
	kind:
		| 'empty-group'
		| 'missing-list'
		| 'hidden-wishes'
		| 'non-member-list'
		| 'non-member-gifts'
		| 'unknown-recipient';
	groupId: string;
	groupName: string;
	uid: string | null;
	userName: string | null;
	count: number;
	inOwnGroupList: boolean | null;
}

export interface MigrationReport {
	createdAt: Date | null;
	mode: 'dry-run' | 'write' | 'write-overwrite';
	stats: Record<string, number>;
	groups: {
		groupId: string;
		name: string;
		members: number;
		households: number;
		wishes: number;
		gifts: number;
	}[];
	issues: MigrationIssue[];
}

export async function loadMigrationReport(): Promise<MigrationReport | null> {
	const snap = await getDoc(doc(db, 'admin', 'migration-report'));
	if (!snap.exists()) return null;
	const data = snap.data();
	const createdAt = data.createdAt as { toDate?: () => Date } | undefined;
	return {
		...(data as Omit<MigrationReport, 'createdAt'>),
		createdAt: createdAt?.toDate?.() ?? null
	};
}

/** Rhyme helper usage of one account (aiUsage/{uid}, written by the poemHint function). */
export interface AiUsage {
	uid: string;
	displayName: string;
	count: number;
	rhymes: number;
	nudge: number;
	photo: number;
	start: number;
	smooth: number;
	inputTokens: number;
	outputTokens: number;
	/** Estimated cost in US dollars (Claude Haiku 5.5: $0.10 / $0.50 per million tokens). */
	costUsd: number;
	lastAt: Date | null;
}

const HAIKU_PRICE_PER_TOKEN = { input: 0.1 / 1_000_000, output: 0.5 / 1_000_000 };

export async function loadAiUsage(): Promise<AiUsage[]> {
	const snap = await getDocs(collection(db, 'aiUsage'));
	const rows = await Promise.all(
		snap.docs.map(async (d) => {
			const u = d.data();
			const profile = await getDoc(doc(db, 'users', d.id));
			const num = (v: unknown) => (typeof v === 'number' ? v : 0);
			const inputTokens = num(u.inputTokens);
			const outputTokens = num(u.outputTokens);
			return {
				uid: d.id,
				displayName: String(profile.data()?.displayName ?? d.id.slice(0, 6) + '…'),
				count: num(u.count),
				rhymes: num(u.rhymes),
				nudge: num(u.nudge),
				photo: num(u.photo),
				start: num(u.start),
				smooth: num(u.smooth),
				inputTokens,
				outputTokens,
				costUsd:
					inputTokens * HAIKU_PRICE_PER_TOKEN.input + outputTokens * HAIKU_PRICE_PER_TOKEN.output,
				lastAt: (u.lastAt as { toDate?: () => Date } | undefined)?.toDate?.() ?? null
			};
		})
	);
	return rows.sort((a, b) => b.count - a.count);
}
