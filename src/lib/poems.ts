/** Poems (see functions/src/poems.ts for publishing). */
import {
	addDoc,
	collection,
	deleteDoc,
	doc,
	onSnapshot,
	query,
	serverTimestamp,
	updateDoc,
	where,
	type DocumentData,
	type Timestamp,
	type Unsubscribe
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import type { Poem, PublishedPoem } from './model';
import { POEM_LANGUAGES, type PoemLanguage } from './language';

const isPoemLanguage = (v: unknown): v is PoemLanguage =>
	POEM_LANGUAGES.includes(v as PoemLanguage);

/** 'poems': shared by the household; 'secretPoems': only for the writer (secret gifts). */
export type PoemStore = 'poems' | 'secretPoems';

const poemsOf = (gid: string, eid: string, store: PoemStore = 'poems') =>
	collection(db, 'groups', gid, 'events', eid, store);

function toPoem(id: string, d: DocumentData): Poem {
	return {
		id,
		authorHouseholdId: String(d.authorHouseholdId ?? ''),
		recipientHouseholdId: String(d.recipientHouseholdId ?? ''),
		giftId: typeof d.giftId === 'string' ? d.giftId : null,
		forWhom: typeof d.forWhom === 'string' ? d.forWhom : null,
		title: String(d.title ?? ''),
		text: String(d.text ?? ''),
		status: d.status === 'ready' ? 'ready' : 'draft',
		revealAuthor: d.revealAuthor === true,
		language: isPoemLanguage(d.language) ? d.language : null,
		updatedBy: String(d.updatedBy ?? ''),
		updatedAt: (d.updatedAt as Timestamp | null | undefined)?.toDate() ?? null
	};
}

/** Our household's poems in this event. */
export function watchOurPoems(
	gid: string,
	eid: string,
	householdId: string,
	next: (p: Poem[]) => void,
	onError?: (e: unknown) => void
): Unsubscribe {
	return onSnapshot(
		query(poemsOf(gid, eid), where('authorHouseholdId', '==', householdId)),
		(s) => next(s.docs.map((d) => toPoem(d.id, d.data()))),
		onError
	);
}

/** My secret poems (for secret gifts) in this event. */
export function watchSecretPoems(
	gid: string,
	eid: string,
	uid: string,
	next: (p: Poem[]) => void,
	onError?: (e: unknown) => void
): Unsubscribe {
	return onSnapshot(
		query(poemsOf(gid, eid, 'secretPoems'), where('ownerUid', '==', uid)),
		(s) => next(s.docs.map((d) => toPoem(d.id, d.data()))),
		onError
	);
}

export function watchPoem(
	gid: string,
	eid: string,
	pid: string,
	next: (p: Poem | null) => void,
	onError?: (e: unknown) => void,
	store: PoemStore = 'poems'
): Unsubscribe {
	return onSnapshot(
		doc(poemsOf(gid, eid, store), pid),
		// Ignore our own pending writes: the editor already shows what we typed.
		(s) => {
			if (s.metadata.hasPendingWrites) return;
			next(s.exists() ? toPoem(s.id, s.data()) : null);
		},
		onError
	);
}

export interface PoemFields {
	recipientHouseholdId: string;
	giftId: string | null;
	forWhom: string;
	title: string;
	text: string;
	status: 'draft' | 'ready';
	revealAuthor: boolean;
	language: PoemLanguage | null;
}

const clean = (f: PoemFields) => ({
	recipientHouseholdId: f.recipientHouseholdId,
	giftId: f.giftId,
	forWhom: f.forWhom.trim().slice(0, 60) || null,
	title: f.title.trim().slice(0, 100),
	text: f.text.slice(0, 20000),
	status: f.status,
	revealAuthor: f.revealAuthor,
	language: f.language
});

export async function createPoem(
	gid: string,
	eid: string,
	authorHouseholdId: string,
	memberId: string,
	fields: PoemFields,
	/** For a secret poem: the writer's account (only they can read it). */
	secretOwnerUid?: string
): Promise<string> {
	const ref = await addDoc(poemsOf(gid, eid, secretOwnerUid ? 'secretPoems' : 'poems'), {
		...clean(fields),
		...(secretOwnerUid ? { ownerUid: secretOwnerUid } : {}),
		authorHouseholdId,
		updatedBy: memberId,
		createdAt: serverTimestamp(),
		updatedAt: serverTimestamp()
	});
	return ref.id;
}

export function savePoem(
	gid: string,
	eid: string,
	pid: string,
	memberId: string,
	fields: PoemFields,
	store: PoemStore = 'poems'
) {
	return updateDoc(doc(poemsOf(gid, eid, store), pid), {
		...clean(fields),
		updatedBy: memberId,
		updatedAt: serverTimestamp()
	});
}

export function deletePoem(gid: string, eid: string, pid: string, store: PoemStore = 'poems') {
	return deleteDoc(doc(poemsOf(gid, eid, store), pid));
}

/** From pakjesavond on: make the finished poems readable for the group (Cloud Function). */
export async function publishPoems(groupId: string): Promise<{ open: boolean; published: number }> {
	const call = httpsCallable<object, { open: boolean; published: number }>(
		functions,
		'publishPoems'
	);
	return (await call({ groupId })).data;
}

export function watchPublishedPoems(
	gid: string,
	eid: string,
	next: (p: PublishedPoem[]) => void,
	onError?: (e: unknown) => void
): Unsubscribe {
	return onSnapshot(
		collection(db, 'groups', gid, 'events', eid, 'publishedPoems'),
		(s) =>
			next(
				s.docs.map((d) => {
					const x = d.data();
					return {
						id: d.id,
						recipientHouseholdId: String(x.recipientHouseholdId ?? ''),
						giftName: typeof x.giftName === 'string' ? x.giftName : null,
						authorName: typeof x.authorName === 'string' ? x.authorName : null,
						forWhom: typeof x.forWhom === 'string' ? x.forWhom : null,
						title: String(x.title ?? ''),
						text: String(x.text ?? ''),
						authorHouseholdId: typeof x.authorHouseholdId === 'string' ? x.authorHouseholdId : null
					};
				})
			),
		onError
	);
}

/** Split a poem into stanzas (separated by empty lines) for reading aloud. */
export function stanzas(text: string): string[] {
	return text
		.replace(/\r\n/g, '\n')
		.split(/\n\s*\n/)
		.map((s) => s.replace(/^\n+|\s+$/g, ''))
		.filter((s) => s.trim().length > 0);
}

/** The stanza around position `pos` (where the cursor is), for the rhyme helper. */
export function stanzaAt(text: string, pos: number): string {
	const t = text.replace(/\r\n/g, '\n');
	const p = Math.max(0, Math.min(pos, t.length));
	const start = t.lastIndexOf('\n\n', p - 1);
	const end = t.indexOf('\n\n', p);
	return t.slice(start < 0 ? 0 : start + 2, end < 0 ? t.length : end).trim();
}

/** The last word before `pos` on a line that has text (to look for rhymes on). */
export function lastWordBefore(text: string, pos: number): string {
	const before = text.slice(0, Math.max(0, pos)).replace(/\r\n/g, '\n');
	const words = before.match(/[\p{L}\p{M}'’-]+/gu);
	return words?.at(-1)?.replace(/^['’-]+|['’-]+$/g, '') ?? '';
}

export type HintKind = 'rhymes' | 'nudge' | 'start';

/** Rhyme helper (Cloud Function `poemHint`): clues only, never whole lines. */
export async function askHint(input: {
	groupId: string;
	kind: HintKind;
	word: string;
	/** The whole poem so far, and the stanza at the cursor. */
	poem: string;
	stanza: string;
	/** Name of the gift the poem goes with. */
	gift: string;
	forWhom: string;
	/** Language of the poem: the hints come in this language. */
	lang: string;
}): Promise<{ suggestions: string[]; remaining: number }> {
	const call = httpsCallable<object, { suggestions: string[]; remaining: number }>(
		functions,
		'poemHint'
	);
	return (await call(input)).data;
}
