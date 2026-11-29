/**
 * Poems: drafts live in events/{eid}/poems, private to the writing household. Once an admin shares
 * the poems (events/{eid}.poemsShared, after the evening), `publishPoems` copies the poems marked
 * "ready" to events/{eid}/publishedPoems, readable by the whole group. The writing household only
 * appears there when they chose to reveal themselves. Not shared (any more): the copies are removed.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export async function publishPoems(
	db: Firestore,
	uid: string,
	input: { groupId?: unknown },
	now = new Date()
) {
	const gid = typeof input.groupId === 'string' ? input.groupId : '';
	if (!gid) throw new HttpsError('invalid-argument', 'group-required');
	const groupRef = db.doc(`groups/${gid}`);
	const group = await groupRef.get();
	if (!group.exists) throw new HttpsError('not-found', 'group-not-found');
	const members = (group.data()?.accounts ?? {}) as Record<string, string>;
	if (!members[uid]) throw new HttpsError('permission-denied', 'not-a-member');

	const eventId = group.data()?.currentEventId as string | undefined;
	if (!eventId) return { open: false, published: 0 };
	const eventRef = groupRef.collection('events').doc(eventId);
	const open = (await eventRef.get()).data()?.poemsShared === true;
	const [poems, secretPoems, published] = await Promise.all([
		open ? eventRef.collection('poems').get() : null,
		open ? eventRef.collection('secretPoems').get() : null,
		eventRef.collection('publishedPoems').get()
	]);
	const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;
	const batch = db.batch();
	const ready = new Set<string>();
	const sources = [
		...(poems?.docs ?? []).map((d) => ({ doc: d, secret: false })),
		...(secretPoems?.docs ?? []).map((d) => ({ doc: d, secret: true }))
	];
	for (const { doc: poem, secret } of sources) {
		const p = poem.data() as {
			status?: string;
			ownerUid?: string;
			recipientHouseholdId?: string;
			authorHouseholdId?: string;
			giftId?: string | null;
			forWhom?: string | null;
			title?: string;
			text?: string;
			revealAuthor?: boolean;
		};
		if (p.status !== 'ready') continue;
		// Secret poems get their own ids, so they never clash with household poems.
		const id = secret ? `secret-${poem.id}` : poem.id;
		ready.add(id);
		const gift = p.giftId
			? await eventRef
					.collection(secret ? 'secretGifts' : 'gifts')
					.doc(p.giftId)
					.get()
			: null;
		const giftName: unknown = gift?.data()?.name;
		// A revealed secret poem is from one person (e.g. "Mama"), not from the household.
		let authorName: string | null = null;
		if (secret && p.revealAuthor === true && p.ownerUid && accounts[p.ownerUid]) {
			const writer = await groupRef.collection('members').doc(accounts[p.ownerUid]).get();
			const name: unknown = writer.data()?.displayName;
			authorName = typeof name === 'string' ? name : null;
		}
		batch.set(eventRef.collection('publishedPoems').doc(id), {
			recipientHouseholdId: p.recipientHouseholdId,
			giftName: typeof giftName === 'string' ? giftName : null,
			forWhom: p.forWhom ?? null,
			title: p.title ?? '',
			text: p.text ?? '',
			authorHouseholdId: !secret && p.revealAuthor === true ? p.authorHouseholdId : null,
			authorName,
			publishedAt: now
		});
	}
	for (const doc of published.docs) if (!ready.has(doc.id)) batch.delete(doc.ref);
	await batch.commit();
	return { open, published: ready.size };
}
