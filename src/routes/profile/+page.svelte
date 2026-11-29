<script lang="ts">
	import PageHeader from '#lib/PageHeader.svelte';
	import Icon from '#lib/Icon.svelte';
	import { LOCALES, LOCALE_NAMES, i18n, isLocale, setLocale, t } from '#lib/i18n/index.svelte.js';
	import Avatar from '#lib/Avatar.svelte';
	import { MAX_NAME_LENGTH, updateDisplayName, updateLanguage } from '#lib/profile.js';
	import { session, signOut } from '#lib/session.svelte.js';
	import {
		disableNotifications,
		enableNotifications,
		notificationsConfigured,
		notificationsEnabled,
		notificationsSupported,
		permissionDenied
	} from '#lib/notifications.js';
	import { onMount } from 'svelte';

	let name = $state(session.name);
	let saving = $state(false);
	let message = $state('');
	let error = $state('');

	// Fill the field once the profile arrives from Firestore (unless the user is typing).
	let touched = false;
	$effect(() => {
		const current = session.profile?.displayName;
		if (current && !touched) name = current;
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!session.user || !trimmed) return;
		saving = true;
		error = '';
		message = '';
		try {
			await updateDisplayName(session.user.uid, trimmed.slice(0, MAX_NAME_LENGTH));
			message = t('common.saved');
			touched = false;
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			saving = false;
		}
	}

	// --- notifications (per device) ---
	let pushSupported = $state<boolean | null>(null);
	let pushOn = $state(false);
	let pushBusy = $state(false);
	let pushError = $state('');
	let pushDenied = $state(false);

	onMount(async () => {
		pushSupported = await notificationsSupported().catch(() => false);
		pushDenied = pushSupported ? permissionDenied() : false;
		const uid = session.user?.uid;
		if (pushSupported && uid) pushOn = await notificationsEnabled(uid).catch(() => false);
	});

	async function togglePush(event: Event) {
		const want = (event.currentTarget as HTMLInputElement).checked;
		const uid = session.user?.uid;
		if (!uid) return;
		pushBusy = true;
		pushError = '';
		try {
			if (want) {
				pushOn = await enableNotifications(uid);
				pushDenied = permissionDenied();
			} else {
				await disableNotifications(uid);
				pushOn = false;
			}
		} catch (e) {
			console.error(e);
			pushError = t('profile.notificationsFailed');
			pushOn = !want;
		} finally {
			pushBusy = false;
		}
	}

	async function logOut() {
		// This device should not get notifications for this account any more.
		const uid = session.user?.uid;
		if (uid && pushOn) await disableNotifications(uid).catch(() => undefined);
		await signOut();
	}

	async function changeLanguage(event: Event) {
		const value = (event.currentTarget as HTMLSelectElement).value;
		if (!isLocale(value)) return;
		setLocale(value);
		if (!session.user) return;
		try {
			await updateLanguage(session.user.uid, value);
		} catch (e) {
			console.error('Could not save language', e);
		}
	}
</script>

<svelte:head><title>{t('nav.profile')} · eSint</title></svelte:head>

<PageHeader eyebrow="eSint" title={t('nav.profile')} />

{#if session.user}
	<div class="card stack">
		<div class="who">
			<Avatar
				name={session.name}
				photoUrl={session.profile?.photoUrl ?? session.user.photoURL}
				size={64}
			/>
			<div>
				<strong>{session.name}</strong>
				<p class="info">{session.user.email}</p>
			</div>
		</div>

		{#if session.profileError}<p class="error">{session.profileError}</p>{/if}

		<form class="stack" onsubmit={save}>
			<label>
				{t('profile.name')}
				<input
					maxlength={MAX_NAME_LENGTH}
					required
					bind:value={name}
					oninput={() => {
						touched = true;
						message = '';
					}}
				/>
			</label>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			{#if message}<p class="info" role="status">{message}</p>{/if}
			<button type="submit" disabled={saving || !session.profile}>
				{saving ? t('common.saving') : t('common.save')}
			</button>
		</form>

		<label>
			{t('profile.language')}
			<select value={i18n.locale} onchange={changeLanguage}>
				{#each LOCALES as l (l)}
					<option value={l}>{LOCALE_NAMES[l]}</option>
				{/each}
			</select>
		</label>

		{#if notificationsConfigured}
			<fieldset class="stack">
				<legend>{t('profile.notifications')}</legend>
				{#if pushSupported === false}
					<p class="info small">{t('profile.notificationsUnsupported')}</p>
				{:else if pushSupported}
					<p class="info small">{t('profile.notificationsExplain')}</p>
					<label class="switch">
						<input
							type="checkbox"
							role="switch"
							checked={pushOn}
							disabled={pushBusy || (pushDenied && !pushOn)}
							onchange={togglePush}
						/>
						{t('profile.notificationsOn')}
					</label>
					{#if pushDenied && !pushOn}
						<p class="info small">{t('profile.notificationsDenied')}</p>
					{/if}
					{#if pushError}<p class="error" role="alert">{pushError}</p>{/if}
				{/if}
			</fieldset>
		{/if}

		<button class="secondary with-icon" type="button" onclick={logOut}>
			<Icon name="logout" />
			{t('profile.signOut')}
		</button>
	</div>
{/if}

<style>
	fieldset {
		border: none;
		padding: 0;
		margin: 0;
	}
	legend {
		font-weight: 600;
		padding: 0;
		margin-bottom: 0.25rem;
	}
	.switch {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.6rem;
		font-weight: 600;
	}
	.switch input {
		width: 2.6rem;
		height: 1.5rem;
		accent-color: var(--red);
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
</style>
