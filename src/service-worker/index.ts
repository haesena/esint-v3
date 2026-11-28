import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';
import { self } from '$app/service-worker';

const sw = self;
const CACHE = `esint-${version}`;
// Manifest paths are relative to the base path; normalise them to absolute URLs.
const ASSETS = [...immutable, ...assets].map(({ path }) => '/' + path.replace(/^\//, ''));
ASSETS.push('/200.html');

sw.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
	);
});

sw.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	// Only handle our own GET requests. Never touch Firebase's reserved /__/ paths
	// (auth handler, init.json) - intercepting them broke OAuth login in eSint v2.
	if (event.request.method !== 'GET' || url.origin !== sw.location.origin) return;
	if (url.pathname.startsWith('/__/')) return;

	if (event.request.mode === 'navigate') {
		// App shell: try the network, fall back to the cached SPA entry page when offline.
		event.respondWith(
			fetch(event.request).catch(async () => (await caches.match('/200.html')) ?? Response.error())
		);
		return;
	}

	if (ASSETS.includes(url.pathname)) {
		event.respondWith(caches.match(event.request).then((cached) => cached ?? fetch(event.request)));
	}
});

// --- Push notifications (sent by the wishWritten Cloud Function as FCM data messages) ---

interface PushData {
	title?: string;
	body?: string;
	url?: string;
	tag?: string;
}

sw.addEventListener('push', (event) => {
	let data: PushData = {};
	try {
		const json = event.data?.json() as { data?: PushData } | undefined;
		data = json?.data ?? {};
	} catch {
		// not JSON: ignore
	}
	if (!data.title) return;
	event.waitUntil(
		sw.registration.showNotification(data.title, {
			body: data.body,
			tag: data.tag,
			icon: '/icons/android-chrome-192x192.png',
			data: { url: data.url ?? '/' }
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL(
		(event.notification.data as { url?: string } | null)?.url ?? '/',
		sw.location.origin
	).href;
	event.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
			const client = clients.find((c) => new URL(c.url).origin === sw.location.origin);
			if (client) {
				await client.focus();
				return client.navigate(url);
			}
			return sw.clients.openWindow(url);
		})
	);
});
