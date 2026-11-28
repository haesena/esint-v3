/**
 * eSint v2 → v3 migration.
 *
 *   node scripts/migrate/run.ts                 dry run: read v2, print summary, write nothing
 *   node scripts/migrate/run.ts --write         write documents that don't exist yet
 *   node scripts/migrate/run.ts --write --overwrite   also replace existing migrated documents
 *   --from-json <file>                          read a v2 JSON export instead of the live database
 *
 * Source (live): V2_CREDENTIALS = path to a service-account key of project esint-v2.
 * Target: Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS) for FIREBASE_PROJECT
 * (default esint-4cc67), or the Firestore emulator when FIRESTORE_EMULATOR_HOST is set.
 *
 * Output contains counts and ids only, never names or wishes (Actions logs can be visible).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { getFirestore } from 'firebase-admin/firestore';
import { transformV2, type V2Data } from './transform.ts';

const args = process.argv.slice(2);
const write = args.includes('--write');
const overwrite = args.includes('--overwrite');
const jsonIndex = args.indexOf('--from-json');
const jsonFile = jsonIndex >= 0 ? args[jsonIndex + 1] : undefined;

const V2_DATABASE_URL = 'https://esint-v2.firebaseio.com';
const V2_PATHS = ['users', 'groups', 'wishlists', 'takenFlag', 'gifts'] as const;

async function readV2(): Promise<V2Data> {
	if (jsonFile) return JSON.parse(readFileSync(jsonFile, 'utf8')) as V2Data;

	const keyFile = process.env.V2_CREDENTIALS;
	if (!keyFile) throw new Error('Set V2_CREDENTIALS to the esint-v2 service-account key file');
	const v2App = initializeApp({ credential: cert(keyFile), databaseURL: V2_DATABASE_URL }, 'v2');
	const db = getDatabase(v2App);
	const data: Record<string, unknown> = {};
	for (const path of V2_PATHS) {
		data[path] = (await db.ref(path).get()).val() ?? undefined;
	}
	return data;
}

function report(lines: string[]) {
	const text = lines.join('\n');
	console.log(text);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function main() {
	const projectId = process.env.FIREBASE_PROJECT ?? 'esint-4cc67';
	const target = getFirestore(initializeApp({ projectId }));

	const plan = transformV2(await readV2());

	const lines = [
		`## eSint v2 → v3 migration (${write ? (overwrite ? 'WRITE + OVERWRITE' : 'WRITE') : 'DRY RUN'})`,
		'',
		`Target project: \`${projectId}\`${process.env.FIRESTORE_EMULATOR_HOST ? ' (emulator)' : ''}`,
		'',
		'| What | Count |',
		'| --- | ---: |',
		...Object.entries(plan.stats).map(([k, v]) => `| ${k} | ${v} |`),
		`| documents | ${plan.docs.length} |`,
		''
	];

	// Check which documents already exist (re-runs must not clobber edits made in v3).
	const refs = plan.docs.map((d) => target.doc(d.path));
	const existing = new Set<string>();
	for (let i = 0; i < refs.length; i += 300) {
		const snaps = await target.getAll(...refs.slice(i, i + 300));
		for (const s of snaps) if (s.exists) existing.add(s.ref.path);
	}
	lines.push(
		`Already in v3: ${existing.size} document(s)${overwrite ? ' (will be replaced)' : ' (will be skipped)'}`
	);

	if (write) {
		const writer = target.bulkWriter();
		let written = 0;
		for (const d of plan.docs) {
			if (existing.has(d.path) && !overwrite) continue;
			void writer.set(target.doc(d.path), d.data);
			written++;
		}
		await writer.close();
		lines.push(`Written: ${written} document(s)`);
	} else {
		lines.push('Nothing written (dry run). Run again with write mode to migrate.');
	}

	lines.push('', `### Warnings (${plan.warnings.length})`, '');
	lines.push(...(plan.warnings.length ? plan.warnings.map((w) => `- ${w}`) : ['None.']));
	report(lines);
}

main().catch((err: unknown) => {
	console.error(err);
	process.exit(1);
});
