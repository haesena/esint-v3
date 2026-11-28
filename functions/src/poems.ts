/**
 * Poems: drafts live in events/{eid}/poems, private to the writing household. From the time of
 * pakjesavond, `publishPoems` (called when someone opens the poems page) copies the poems marked
 * "ready" to events/{eid}/publishedPoems, readable by the whole group. The writing household only
 * appears there when they chose to reveal themselves.
 */
import type { Firestore, Timestamp } from 'firebase-admin/firestore';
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
	const accounts = (group.data()?.accounts ?? {}) as Record<string, string>;
	if (!accounts[uid]) throw new HttpsError('permission-denied', 'not-a-member');

	const eventId = group.data()?.currentEventId as string | undefined;
	if (!eventId) return { open: false, published: 0 };
	const eventRef = groupRef.collection('events').doc(eventId);
	const at = (await eventRef.get()).data()?.celebrationAt as Timestamp | null | undefined;
	if (!at || at.toMillis() > now.getTime()) return { open: false, published: 0 };

	const [poems, published] = await Promise.all([
		eventRef.collection('poems').get(),
		eventRef.collection('publishedPoems').get()
	]);
	const batch = db.batch();
	const ready = new Set<string>();
	for (const poem of poems.docs) {
		const p = poem.data() as {
			status?: string;
			recipientHouseholdId?: string;
			authorHouseholdId?: string;
			forWhom?: string | null;
			title?: string;
			text?: string;
			revealAuthor?: boolean;
		};
		if (p.status !== 'ready') continue;
		ready.add(poem.id);
		batch.set(eventRef.collection('publishedPoems').doc(poem.id), {
			recipientHouseholdId: p.recipientHouseholdId,
			forWhom: p.forWhom ?? null,
			title: p.title ?? '',
			text: p.text ?? '',
			authorHouseholdId: p.revealAuthor === true ? p.authorHouseholdId : null,
			publishedAt: now
		});
	}
	for (const doc of published.docs) if (!ready.has(doc.id)) batch.delete(doc.ref);
	await batch.commit();
	return { open: true, published: ready.size };
}
