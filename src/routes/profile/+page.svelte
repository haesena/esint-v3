<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { LOCALES, LOCALE_NAMES, i18n, isLocale, setLocale, t } from '#lib/i18n/index.svelte.js';
	import Avatar from '#lib/Avatar.svelte';
	import { MAX_NAME_LENGTH, updateDisplayName, updateLanguage } from '#lib/profile.js';
	import { session, signOut } from '#lib/session.svelte.js';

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

<h1>{t('nav.profile')}</h1>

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

		<button class="secondary with-icon" type="button" onclick={() => signOut()}>
			<Icon name="logout" />
			{t('profile.signOut')}
		</button>
	</div>
{/if}

<style>
	h1 {
		color: var(--red);
	}
	.who {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
</style>
