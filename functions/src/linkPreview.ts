/**
 * Link previews for wishes (title + first image, like chat apps show).
 * Fetching arbitrary URLs from a server is risky (SSRF), so we only allow http(s), refuse hosts
 * that resolve to private/internal addresses, follow at most 3 redirects (each checked), stop
 * after 6 s and read at most 512 KB.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface LinkPreview {
	title: string | null;
	image: string | null;
	siteName: string | null;
}

const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 3;

/** IPv4/IPv6 addresses that must never be fetched (loopback, private, link-local, metadata, …). */
export function isPrivateAddress(ip: string): boolean {
	if (isIP(ip) === 4) {
		const [a, b] = ip.split('.').map(Number);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			a >= 224
		);
	}
	const v6 = ip.toLowerCase();
	if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
	return (
		v6 === '::' ||
		v6 === '::1' ||
		v6.startsWith('fc') ||
		v6.startsWith('fd') ||
		v6.startsWith('fe80')
	);
}

async function assertPublicHost(url: URL, allowPrivate: boolean) {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
	if (allowPrivate) return;
	const host = url.hostname.replace(/^\[|\]$/g, '');
	const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
	if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error('private host');
}

function decode(s: string): string {
	return s
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
		.trim();
}

/** Extract title, image and site name from HTML (Open Graph, Twitter cards, <title>, first <img>). */
export function parsePreview(html: string, pageUrl: string): LinkPreview {
	const meta = new Map<string, string>();
	for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
		const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
		const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag);
		const value = content?.[1] ?? content?.[2];
		if (key && value && !meta.has(key)) meta.set(key, decode(value));
	}
	const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
	const firstImg = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];

	const rawImage =
		meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('twitter:image') ?? firstImg;
	let image: string | null = null;
	if (rawImage) {
		try {
			const abs = new URL(decode(rawImage), pageUrl);
			// Only https images: http images would be blocked as mixed content in the app.
			if (abs.protocol === 'http:') abs.protocol = 'https:';
			if (abs.protocol === 'https:' && abs.href.length <= 2048) image = abs.href;
		} catch {
			image = null;
		}
	}
	const clip = (s: string | undefined) =>
		s ? s.replace(/\s+/g, ' ').trim().slice(0, 200) || null : null;
	return {
		title: clip(
			meta.get('og:title') ?? meta.get('twitter:title') ?? (titleTag ? decode(titleTag) : undefined)
		),
		image,
		siteName: clip(meta.get('og:site_name'))
	};
}

async function readLimited(res: Response): Promise<string> {
	const reader = res.body?.getReader();
	if (!reader) return '';
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (size < MAX_BYTES) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.byteLength;
	}
	await reader.cancel().catch(() => undefined);
	return new TextDecoder('utf-8', { fatal: false }).decode(
		Buffer.concat(chunks).subarray(0, MAX_BYTES)
	);
}

/** Fetch a page and build its preview. Returns null when the page can't be read. */
export async function fetchPreview(
	rawUrl: string,
	opts: { allowPrivate?: boolean } = {}
): Promise<LinkPreview | null> {
	let url = new URL(rawUrl);
	const signal = AbortSignal.timeout(TIMEOUT_MS);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		await assertPublicHost(url, opts.allowPrivate ?? false);
		const res = await fetch(url, {
			redirect: 'manual',
			signal,
			headers: {
				// Many shops only serve meta tags to browser-like or link-preview user agents.
				'User-Agent':
					'Mozilla/5.0 (compatible; eSintLinkPreview/1.0; +https://esint-4cc67.web.app)',
				Accept: 'text/html,application/xhtml+xml',
				'Accept-Language': 'nl,en;q=0.8,de;q=0.6,fr;q=0.5'
			}
		});
		if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
			url = new URL(res.headers.get('location') as string, url);
			continue;
		}
		if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return null;
		return parsePreview(await readLimited(res), url.href);
	}
	return null;
}
