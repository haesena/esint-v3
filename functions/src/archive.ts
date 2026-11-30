/**
 * Poem archive: groups/{gid}/archivePoems, readable by everyone in the group.
 * - After the evening an admin puts this year's finished poems in the archive
 *   (`archiveEventPoems`): every poem marked "ready" (household and secret poems) is copied as if
 *   someone had typed it in, signed "Sint" unless the writers chose to show their name. Running it
 *   again updates the copies; `undo` takes this year's copies out again.
 * - Admins and members the admin chose (group.archivists) type in poems from earlier years in
 *   the app (Firestore rules), helped by `transcribePoem`: a photo of a printed poem, read by
 *   Claude Haiku, which the writer then corrects. Writers of this year's poems can use it too.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { DocumentSnapshot, Firestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { HINT_MODEL } from './hints.js';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** The group and the caller's member document; throws when the caller is not a member. */
async function membership(db: Firestore, uid: string, input: { groupId?: unknown }) {
	const gid = str(input.groupId, 100);
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const groupRef = db.doc(`groups/${gid}`);
	const group = await groupRef.get();
	const mid = (group.data()?.accounts as Record<string, string> | undefined)?.[uid];
	if (!group.exists || !mid) throw new HttpsError('permission-denied', 'not-a-member');
	const member = await groupRef.collection('members').doc(mid).get();
	const archivists = (group.data()?.archivists ?? []) as string[];
	return {
		gid,
		groupRef,
		group,
		mid,
		member,
		isAdmin: member.data()?.role === 'admin',
		isArchivist: archivists.includes(mid)
	};
}

/** Document id of the archive copy of an event poem (stable, so archiving again updates it). */
export const archiveId = (eventId: string, poemId: string, secret: boolean) =>
	`ev-${eventId}-${secret ? 'secret-' : ''}${poemId}`;

/** The part of a Storage bucket used here (injectable for tests; null = no Storage). */
export interface ScanBucket {
	copy(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
}

/** Copy of a poem's scan in the archive folder (the event poem's scan stays private). */
async function copyScan(
	bucket: ScanBucket | null,
	original: unknown,
	gid: string,
	id: string
): Promise<{ path: string; contentType: string } | null> {
	const o = (original ?? {}) as { path?: unknown; contentType?: unknown };
	if (!bucket || typeof o.path !== 'string' || typeof o.contentType !== 'string') return null;
	const to = `groups/${gid}/archive/${id}/${o.path.split('/').pop()}`;
	try {
		await bucket.copy(o.path, to);
		return { path: to, contentType: o.contentType };
	} catch (e) {
		// The poem goes to the archive anyway, without its scan.
		console.warn('Scan not copied', id, e);
		return null;
	}
}

async function removeScans(bucket: ScanBucket | null, docs: { data(): Record<string, unknown> }[]) {
	if (!bucket) return;
	for (const d of docs) {
		const path = (d.data().original as { path?: unknown } | null | undefined)?.path;
		if (typeof path === 'string') await bucket.remove(path).catch(() => undefined);
	}
}

export async function archiveEventPoems(
	db: Firestore,
	uid: string,
	input: { groupId?: unknown; undo?: unknown },
	now = new Date(),
	bucket: ScanBucket | null = null
): Promise<{ archived: number; removed: number }> {
	const { groupRef, group, isAdmin } = await membership(db, uid, input);
	if (!isAdmin) throw new HttpsError('permission-denied', 'admins-only');
	const eventId = group.data()?.currentEventId as string | undefined;
	if (!eventId) return { archived: 0, removed: 0 };
	const eventRef = groupRef.collection('events').doc(eventId);
	const archive = groupRef.collection('archivePoems');
	const existing = await archive.where('sourceEventId', '==', eventId).get();

	if (input.undo === true) {
		const batch = db.batch();
		existing.docs.forEach((d) => batch.delete(d.ref));
		batch.update(eventRef, { archivedAt: null });
		await batch.commit();
		await removeScans(bucket, existing.docs);
		return { archived: 0, removed: existing.size };
	}

	const [poems, secretPoems, households] = await Promise.all([
		eventRef.collection('poems').get(),
		eventRef.collection('secretPoems').get(),
		groupRef.collection('households').get()
	]);
	const householdName = (hid: unknown) =>
		String(households.docs.find((h) => h.id === hid)?.data().name ?? '');
	const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;

	const keep = new Set<string>();
	const batch = db.batch();
	const sources = [
		...poems.docs.map((doc) => ({ doc, secret: false })),
		...secretPoems.docs.map((doc) => ({ doc, secret: true }))
	];
	for (const { doc, secret } of sources) {
		const p = doc.data();
		if (p.status !== 'ready') continue;
		const id = archiveId(eventId, doc.id, secret);
		keep.add(id);
		const gift: DocumentSnapshot | null =
			typeof p.giftId === 'string'
				? await eventRef
						.collection(secret ? 'secretGifts' : 'gifts')
						.doc(p.giftId)
						.get()
				: null;
		// Signed "Sint" (empty) unless the writers chose to show their name: the household, or for
		// a secret poem the one person who wrote it (e.g. "Mama").
		let from = '';
		if (p.revealAuthor === true) {
			if (secret && typeof p.ownerUid === 'string' && accounts[p.ownerUid]) {
				const writer = await groupRef.collection('members').doc(accounts[p.ownerUid]).get();
				from = str(writer.data()?.displayName, 60);
			} else if (!secret) from = householdName(p.authorHouseholdId).slice(0, 60);
		}
		const forWhom = str(p.forWhom, 60) || householdName(p.recipientHouseholdId).slice(0, 60) || '?';
		const before = existing.docs.find((d) => d.id === id)?.data();
		batch.set(archive.doc(id), {
			forWhom,
			from,
			title: str(p.title, 200),
			text: str(p.text, 20000),
			giftName: str(gift?.data()?.name, 200) || null,
			giftId: secret ? null : typeof p.giftId === 'string' ? p.giftId : null,
			recipientHouseholdId:
				typeof p.recipientHouseholdId === 'string' ? p.recipientHouseholdId : null,
			memberId: null,
			original: await copyScan(bucket, p.original, groupRef.id, id),
			language: typeof p.language === 'string' ? p.language : null,
			sourceEventId: eventId,
			addedBy: uid,
			createdAt: (before?.createdAt as Timestamp | undefined) ?? now,
			updatedAt: now
		});
	}
	// Poems that are no longer "ready" (or were deleted) leave the archive again.
	const stale = existing.docs.filter((d) => !keep.has(d.id));
	stale.forEach((d) => batch.delete(d.ref));
	batch.update(eventRef, { archivedAt: now });
	await batch.commit();
	await removeScans(bucket, stale);
	return { archived: keep.size, removed: stale.length };
}

// --- photo → text ---

/** Photos read per group per day: a family typing in its archive, not a scanning service. */
export const PHOTOS_PER_DAY = 100;
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
type MediaType = (typeof MEDIA_TYPES)[number];
/** Base64 length of a file of about 6.5 MB (photos are sent resized, ~0.5 MB; PDFs as they are). */
const MAX_IMAGE = 9_000_000;

export interface Transcript {
	title: string;
	text: string;
}

/** The model call, injectable for tests. */
export type Read = (
	image: string,
	mediaType: MediaType
) => Promise<Transcript & { inputTokens: number; outputTokens: number }>;

const READ_PROMPT =
	'This is a photo or scan (image or PDF) of a printed or handwritten Sinterklaas poem. Copy the poem exactly as it ' +
	'is written: same words, spelling, line breaks, and an empty line between stanzas. Do not ' +
	'correct, translate, complete or explain anything. If there is a heading or title above the ' +
	'poem (not "Sinterklaas" alone and not a date), give it as the title, otherwise an empty ' +
	'title. Leave out a signature such as "Sint" or "Sinterklaas en Piet" at the end. If you ' +
	'cannot read the photo, return an empty text.';

export function anthropicRead(apiKey: string): Read {
	const client = new Anthropic({ apiKey });
	const format = zodOutputFormat(z.object({ title: z.string(), text: z.string() }));
	return async (image, mediaType) => {
		const res = await client.messages.parse({
			model: HINT_MODEL,
			max_tokens: 4096,
			thinking: { type: 'disabled' },
			messages: [
				{
					role: 'user',
					content: [
						mediaType === 'application/pdf'
							? {
									type: 'document',
									source: { type: 'base64', media_type: 'application/pdf', data: image }
								}
							: { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
						{ type: 'text', text: READ_PROMPT }
					]
				}
			],
			output_config: { format }
		});
		const tokens = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
		if (res.stop_reason === 'refusal' || !res.parsed_output)
			return { title: '', text: '', ...tokens };
		return { ...res.parsed_output, ...tokens };
	};
}

const today = (now: Date) => now.toISOString().slice(0, 10);

export async function transcribePoem(
	db: Firestore,
	read: Read | null,
	uid: string,
	input: { groupId?: unknown; image?: unknown; mediaType?: unknown },
	now = new Date()
): Promise<Transcript> {
	// Everyone in the group: archivists for old poems, and writers who first wrote a poem on paper.
	const { groupRef } = await membership(db, uid, input);
	const image = typeof input.image === 'string' ? input.image : '';
	const mediaType = MEDIA_TYPES.find((m) => m === input.mediaType);
	if (!image || !mediaType || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(image)) {
		throw new HttpsError('invalid-argument', 'image');
	}
	if (!read) throw new HttpsError('failed-precondition', 'hints-unavailable');

	const usageRef = groupRef.collection('hintUsage').doc(`photos-${today(now)}`);
	const userRef = db.doc(`aiUsage/${uid}`);
	await db.runTransaction(async (tx) => {
		const [usage, mine] = await Promise.all([tx.get(usageRef), tx.get(userRef)]);
		const n = Number(usage.data()?.count ?? 0);
		if (n >= PHOTOS_PER_DAY) throw new HttpsError('resource-exhausted', 'photo-limit');
		tx.set(usageRef, { count: n + 1, day: today(now) });
		const u: Record<string, unknown> = mine.data() ?? {};
		tx.set(userRef, {
			...u,
			count: Number(u.count ?? 0) + 1,
			photo: Number(u.photo ?? 0) + 1,
			firstAt: u.firstAt ?? now,
			lastAt: now
		});
	});

	const answer = await read(image, mediaType);
	await db.runTransaction(async (tx) => {
		const u = (await tx.get(userRef)).data() ?? {};
		tx.update(userRef, {
			inputTokens: Number(u.inputTokens ?? 0) + answer.inputTokens,
			outputTokens: Number(u.outputTokens ?? 0) + answer.outputTokens
		});
	});
	return { title: answer.title.trim().slice(0, 200), text: answer.text.trim().slice(0, 20000) };
}
