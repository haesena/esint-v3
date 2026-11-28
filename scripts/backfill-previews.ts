/**
 * Fetch link previews for wishes that have a link but no preview yet (e.g. migrated v2 wishes).
 * New and edited wishes get their preview from the wishWritten Cloud Function automatically.
 *
 *   node scripts/backfill-previews.ts
 *
 * Credentials: GOOGLE_APPLICATION_CREDENTIALS for FIREBASE_PROJECT (default esint-4cc67), or the
 * Firestore emulator. Output: counts only.
 */
import { appendFileSync } from 'node:fs';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { fetchPreview } from '../functions/src/linkPreview.ts';

const CONCURRENCY = 4;
const db = getFirestore(
	initializeApp({ projectId: process.env.FIREBASE_PROJECT ?? 'esint-4cc67' })
);

const snap = await db.collectionGroup('wishes').get();
const todo = snap.docs.filter((d) => {
	const w = d.data();
	return typeof w.url === 'string' && w.url && w.preview === undefined;
});

let withImage = 0;
let withTitleOnly = 0;
let failed = 0;

async function handle(doc: QueryDocumentSnapshot) {
	let preview = null;
	try {
		preview = await fetchPreview(String(doc.data().url));
	} catch {
		preview = null;
	}
	if (preview?.image) withImage++;
	else if (preview?.title) withTitleOnly++;
	else failed++;
	await doc.ref.update({
		preview: {
			title: null,
			image: null,
			siteName: null,
			...preview,
			fetchedAt: FieldValue.serverTimestamp()
		}
	});
}

for (let i = 0; i < todo.length; i += CONCURRENCY) {
	await Promise.all(todo.slice(i, i + CONCURRENCY).map(handle));
}

const lines = [
	'## Link previews backfilled',
	'',
	`Wishes checked: ${snap.size}, with a link but no preview: ${todo.length}`,
	`With image: ${withImage} · title only: ${withTitleOnly} · not readable (dead link / blocked): ${failed}`
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY)
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
await Promise.all(getApps().map((a) => deleteApp(a)));
process.exit(0);
