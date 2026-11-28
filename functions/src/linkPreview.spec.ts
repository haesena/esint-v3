import { describe, expect, it } from 'vitest';
import { isPrivateAddress, parsePreview } from './linkPreview.js';

describe('parsePreview', () => {
	it('reads Open Graph tags and resolves relative images', () => {
		const html = `<html><head>
			<title>Fallback</title>
			<meta property="og:title" content="LEGO Technic &amp; meer">
			<meta content="/img/lego.jpg" property="og:image" />
			<meta property="og:site_name" content='LEGO.com'>
		</head></html>`;
		expect(parsePreview(html, 'https://www.lego.com/nl-be/product/1')).toEqual({
			title: 'LEGO Technic & meer',
			image: 'https://www.lego.com/img/lego.jpg',
			siteName: 'LEGO.com'
		});
	});

	it('falls back to twitter tags, <title> and the first image, upgrading http to https', () => {
		const html = '<title> Mijn   winkel </title><body><img src="http://cdn.shop.be/a.png"></body>';
		expect(parsePreview(html, 'https://shop.be/x')).toEqual({
			title: 'Mijn winkel',
			image: 'https://cdn.shop.be/a.png',
			siteName: null
		});
	});

	it('returns nulls for a page without useful tags', () => {
		expect(parsePreview('<p>hoi</p>', 'https://a.be')).toEqual({
			title: null,
			image: null,
			siteName: null
		});
	});
});

describe('isPrivateAddress', () => {
	it('blocks loopback, private, link-local and metadata addresses', () => {
		for (const ip of [
			'127.0.0.1',
			'10.1.2.3',
			'172.16.0.1',
			'192.168.1.1',
			'169.254.169.254',
			'100.64.0.1',
			'::1',
			'fd00::1',
			'fe80::1',
			'::ffff:127.0.0.1',
			'0.0.0.0'
		]) {
			expect(isPrivateAddress(ip), ip).toBe(true);
		}
	});

	it('allows public addresses', () => {
		for (const ip of ['8.8.8.8', '151.101.1.140', '2a00:1450:4001:80b::200e']) {
			expect(isPrivateAddress(ip), ip).toBe(false);
		}
	});
});
