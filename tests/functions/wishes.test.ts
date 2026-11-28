/** Integration tests for the wish trigger (history + link preview) against the emulators. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const admin = getApps()[0] ?? initializeApp({ projectId: 'demo-esint' });
const db = getFirestore(admin);
let server: Server;
let base = '';

beforeAll(async () => {
	server = createServer((req, res) => {
		if (req.url === '/redirect') {
			res.writeHead(302, { Location: '/lego' }).end();
			return;
		}
		res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
		res.end(
			req.url === '/lego'
				? '<html><head><meta property="og:title" content="LEGO Technic"><meta property="og:image" content="/lego.jpg"><meta property="og:site_name" content="LEGO.com"></head></html>'
				: '<html><title>Iets anders</title></html>'
		);
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	server.close();
	await deleteApp(admin);
});

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end) {
		const v = await read();
		if (v !== undefined) return v;
		await new Promise((r) => setTimeout(r, 300));
	}
	throw new Error('timed out');
}

const wishRef = (id: string) => db.doc(`groups/gw/households/h1/wishes/${id}`);
const previewOf = (id: string) => async () =>
	(await wishRef(id).get()).data()?.preview as Record<string, unknown> | undefined;

describe('wish trigger', () => {
	it('adds a link preview (following a redirect)', async () => {
		await wishRef('w1').set({
			name: 'Lego',
			url: `${base}/redirect`,
			urlTitle: null,
			createdBy: 'm1'
		});
		const preview = await waitFor(previewOf('w1'));
		expect(preview).toMatchObject({
			title: 'LEGO Technic',
			image: 'https://127.0.0.1:' + base.split(':')[2] + '/lego.jpg',
			siteName: 'LEGO.com'
		});
	});

	it('keeps the previous version in history and refreshes the preview when the link changes', async () => {
		await wishRef('w2').set({ name: 'Boek', url: `${base}/lego`, urlTitle: null, createdBy: 'm1' });
		await waitFor(previewOf('w2'));
		await wishRef('w2').update({ name: 'Dik boek', url: `${base}/other` });
		const history = await waitFor(async () => {
			const s = await wishRef('w2').collection('history').get();
			return s.empty ? undefined : s.docs.map((d) => d.data());
		});
		expect(history).toEqual([expect.objectContaining({ name: 'Boek', url: `${base}/lego` })]);
		const preview = await waitFor(async () => {
			const p = await previewOf('w2')();
			return p?.title === 'Iets anders' ? p : undefined;
		});
		expect(preview).toMatchObject({ title: 'Iets anders', image: null });
		// The preview update itself must not create another history entry.
		await new Promise((r) => setTimeout(r, 1500));
		expect((await wishRef('w2').collection('history').get()).size).toBe(1);
		expect((await wishRef('w2').get()).data()?.historyCount).toBe(1);
	});

	it('removes the preview when the link is removed', async () => {
		await wishRef('w3').set({
			name: 'Sjaal',
			url: `${base}/lego`,
			urlTitle: null,
			createdBy: 'm1'
		});
		await waitFor(previewOf('w3'));
		await wishRef('w3').update({ url: null });
		await waitFor(async () =>
			(await wishRef('w3').get()).data()?.preview === undefined ? true : undefined
		);
		expect((await wishRef('w3').get()).data()).not.toHaveProperty('preview');
	});
});
