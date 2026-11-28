/**
 * Delete all app data except accounts, to start a fresh migration from eSint v2.
 * Deletes the collections groups (with members, households, wishes, events, ...), invites and
 * admin. Keeps users/ (profiles, language) and Firebase Auth accounts incl. the superadmin claim.
 *
 *   node scripts/reset-data.ts            counts only (dry run)
 *   node scripts/reset-data.ts --write    really delete
 *
 * Credentials: GOOGLE_APPLICATION_CREDENTIALS for FIREBASE_PROJECT (default esint-4cc67), or the
 * Firestore emulator. Output: counts only.
 */
import { appendFileSync } from 'node:fs';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const COLLECTIONS = ['groups', 'invites', 'admin'];
const write = process.argv.includes('--write');
const db = getFirestore(
	initializeApp({ projectId: process.env.FIREBASE_PROJECT ?? 'esint-4cc67' })
);

const lines = [`## Reset data (${write ? 'DELETE' : 'DRY RUN, deletes nothing'})`, ''];
for (const name of COLLECTIONS) {
	const count = (await db.collection(name).count().get()).data().count;
	if (write) await db.recursiveDelete(db.collection(name));
	lines.push(
		`- ${name}: ${count} document(s)${write ? ' deleted, with everything below them' : ''}`
	);
}
lines.push(
	'',
	'Kept: users and login accounts. Next: Admin tasks → migrate-write, then link accounts.'
);
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY)
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
await Promise.all(getApps().map((a) => deleteApp(a)));
process.exit(0);
