<script lang="ts">
	import PrintSheet from '#lib/PrintSheet.svelte';
	import { i18n, t } from '#lib/i18n/index.svelte.js';
	import '../app.css';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/Avatar.svelte';
	import BottomNav from '#lib/BottomNav.svelte';
	import { watchActiveGroup } from '#lib/activeGroup.svelte.js';
	import { isPublicPath, safeRedirect } from '#lib/redirect.js';
	import { session } from '#lib/session.svelte.js';
	import { refreshNotificationToken } from '#lib/notifications.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Keep <html lang> in sync with the chosen language (screen readers, hyphenation).
	$effect(() => {
		document.documentElement.lang = i18n.locale;
	});

	// Push tokens can change: keep this device's token up to date (only if notifications are on).
	$effect(() => {
		const uid = session.user?.uid;
		if (!uid || typeof Notification === 'undefined') return;
		refreshNotificationToken(uid).catch((e: unknown) => console.warn('Push token refresh', e));
	});

	// My groups and the active one, for the start page and the bottom navigation.
	$effect(() => {
		const uid = session.user?.uid;
		if (!uid) return;
		return watchActiveGroup(uid);
	});

	const publicPage = $derived(isPublicPath(page.url.pathname));
	// Render only when the login state matches the page, so private pages never flash.
	const canRender = $derived(session.ready && (publicPage ? !session.user : !!session.user));

	$effect(() => {
		if (!session.ready) return;
		if (!session.user && !publicPage) {
			const back = page.url.pathname + page.url.search;
			const plain = back === '/' || session.signedOutOnPurpose;
			session.signedOutOnPurpose = false;
			void goto(
				plain ? resolve('/login') : resolve(`/login?redirect=${encodeURIComponent(back)}`),
				{ replaceState: true }
			);
		} else if (session.user && publicPage) {
			// Same-site path validated by safeRedirect(); the app has no base path.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void goto(safeRedirect(page.url.searchParams.get('redirect')), { replaceState: true });
		}
	});
</script>

{#if session.user}
	<header>
		<a class="brand" href={resolve('/')}>eSint</a>
		<a class="me" href={resolve('/profile')} aria-label={t('nav.profile')}>
			<Avatar name={session.name} photoUrl={session.profile?.photoUrl ?? session.user.photoURL} />
		</a>
	</header>
{/if}

<main>
	{#if canRender}
		{@render children()}
	{:else}
		<p class="loading" aria-live="polite">{t('common.loading')}</p>
	{/if}
</main>

{#if canRender && session.user && !publicPage}
	<BottomNav />
{/if}

<PrintSheet />

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.5rem 1rem;
		background: var(--red);
		color: #fff;
		position: sticky;
		top: 0;
	}
	.brand {
		color: #fff;
		font-weight: 800;
		font-size: 1.25rem;
		text-decoration: none;
	}
	.me {
		display: flex;
		text-decoration: none;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		/* Room for the bottom navigation. */
		padding: 1.5rem 1rem calc(5.5rem + env(safe-area-inset-bottom));
	}
	.loading {
		text-align: center;
		color: var(--muted);
		margin-top: 4rem;
	}
</style>
