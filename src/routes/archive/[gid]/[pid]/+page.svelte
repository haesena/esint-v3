<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FunctionsError } from 'firebase/functions';
	import GroupName from '#lib/GroupName.svelte';
	import Icon from '#lib/Icon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import { activeGroup } from '#lib/activeGroup.svelte.js';
	import {
		canArchive,
		deleteArchivePoem,
		saveArchivePoem,
		transcribePoem,
		watchArchivePoem
	} from '#lib/archive.js';
	import { watchGroup, watchMembers } from '#lib/groups.js';
	import { LOCALE_NAMES, t } from '#lib/i18n/index.svelte.js';
	import { POEM_LANGUAGES, detectLanguage, type PoemLanguage } from '#lib/language.js';
	import type { ArchivePoem, Group, Member } from '#lib/model.js';
	import { session } from '#lib/session.svelte.js';

	/** Type in (or correct) a poem of an earlier year; "Save and next" for typing many in a row. */
	const gid = $derived(page.params.gid ?? '');
	const pid = $derived(page.params.pid ?? 'new');
	const isNew = $derived(pid === 'new');

	let group = $state<Group | null | undefined>(undefined);
	let members = $state<Member[]>([]);
	$effect(() => watchGroup(gid, (g) => (group = g)));
	$effect(() => watchMembers(gid, (m) => (members = m)));
	const me = $derived(members.find((m) => m.uid === session.user?.uid));
	const allowed = $derived(canArchive(group, me));
	/** Other groups where I may add poems (to switch the group of a new poem). */
	const myGroups = $derived(activeGroup.memberships ?? []);

	// The last year typed stays for the next poem (and the next visit).
	const YEAR_KEY = 'esint.archiveYear';
	function lastYear(): number {
		try {
			const y = Number(localStorage.getItem(YEAR_KEY));
			if (y >= 1900 && y <= 2100) return y;
		} catch {
			// No storage (private mode): use last year.
		}
		return new Date().getFullYear() - 1;
	}

	let year = $state(lastYear());
	let forWhom = $state('');
	let from = $state('');
	let title = $state('');
	let text = $state('');
	let language = $state<PoemLanguage | null>(null);
	let existing = $state<ArchivePoem | null | undefined>(undefined);

	$effect(() => {
		if (isNew) {
			existing = null;
			return;
		}
		return watchArchivePoem(gid, pid, (p) => {
			// Fill the form once; later changes from others don't overwrite typing.
			if (existing === undefined && p) {
				year = p.year;
				forWhom = p.forWhom;
				from = p.from;
				title = p.title;
				text = p.text;
				language = p.language;
			}
			existing = p;
		});
	});
	const readOnly = $derived(!!existing?.sourceEventId);
	const detected = $derived(detectLanguage(text));
	const names = $derived([...new Set(members.map((m) => m.displayName))].sort());

	let busy = $state(false);
	let error = $state('');
	let saved = $state(false);
	let forWhomEl = $state<HTMLInputElement>();

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const uid = session.user?.uid;
		if (!uid || readOnly || !forWhom.trim() || !text.trim()) return;
		busy = true;
		error = '';
		saved = false;
		try {
			await saveArchivePoem(
				gid,
				isNew ? null : pid,
				uid,
				{ year, forWhom, from, title, text, language },
				existing ? { addedBy: existing.addedBy } : undefined
			);
			try {
				localStorage.setItem(YEAR_KEY, String(year));
			} catch {
				// Not remembered: fine.
			}
			if (isNew) {
				// Next poem: same year and signature, the rest empty.
				forWhom = '';
				title = '';
				text = '';
				language = null;
				saved = true;
				forWhomEl?.focus();
				window.scrollTo({ top: 0, behavior: 'smooth' });
			} else {
				await goto(resolve('/archive'));
			}
		} catch (e) {
			console.error(e);
			error = t('common.saveFailed');
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (isNew || readOnly || !confirm(t('archive.confirmDelete'))) return;
		try {
			await deleteArchivePoem(gid, pid);
			await goto(resolve('/archive'));
		} catch (e) {
			console.error(e);
			error = t('wish.deleteFailed');
		}
	}

	// --- photo → text ---
	let reading = $state(false);
	let photoError = $state('');
	async function photoChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		reading = true;
		photoError = '';
		saved = false;
		try {
			const r = await transcribePoem(gid, file);
			if (!r.text) {
				photoError = t('archive.readFailed');
				return;
			}
			if (!text.trim() || confirm(t('archive.replaceText'))) {
				text = r.text;
				if (r.title && !title.trim()) title = r.title;
			}
		} catch (e) {
			console.error(e);
			photoError =
				e instanceof FunctionsError && e.message === 'photo-limit'
					? t('archive.photoLimit')
					: t('archive.readFailed');
		} finally {
			reading = false;
		}
	}
</script>

<svelte:head><title>{t('archive.title')} · eSint</title></svelte:head>

<PageHeader
	{gid}
	title={isNew ? t('archive.new') : t('archive.edit')}
	back={resolve('/archive')}
	backLabel={t('archive.title')}
>
	{#snippet actions()}
		{#if !isNew && allowed && !readOnly}
			<IconButton icon="trash" label={t('poems.delete')} onclick={remove} />
		{/if}
	{/snippet}
</PageHeader>

{#if group === undefined || (group && !me)}
	<p class="info">{t('common.loading')}</p>
{:else if !allowed}
	<p class="card">{t('archive.notAllowed')}</p>
{:else if !isNew && existing === null}
	<p class="card">{t('poems.notFound')}</p>
{:else if readOnly}
	<p class="card info">{t('archive.fromThisYear')}</p>
{:else}
	<form class="card stack" onsubmit={save}>
		{#if saved}<p class="saved" role="status">{t('archive.saved')}</p>{/if}

		{#if isNew && myGroups.length > 1}
			<label>
				{t('archive.group')}
				<select
					value={gid}
					onchange={(e) =>
						goto(resolve('/archive/[gid]/[pid]', { gid: e.currentTarget.value, pid: 'new' }))}
				>
					{#each myGroups as m (m.groupId)}
						<option value={m.groupId}><GroupName gid={m.groupId} /></option>
					{/each}
				</select>
			</label>
		{/if}

		<div class="photo">
			<label class="button secondary with-icon" aria-busy={reading}>
				<Icon name="camera" />
				{reading ? t('archive.reading') : t('archive.photo')}
				<input
					type="file"
					accept="image/*"
					capture="environment"
					disabled={reading}
					onchange={photoChosen}
				/>
			</label>
			<p class="info small">{t('archive.photoHint')}</p>
			{#if photoError}<p class="error small" role="alert">{photoError}</p>{/if}
		</div>

		<div class="two">
			<label class="year">
				{t('archive.year')}
				<input type="number" min="1900" max="2100" required bind:value={year} />
			</label>
			<label class="grow">
				{t('archive.forWhom')}
				<input
					required
					maxlength="60"
					list="archive-names"
					bind:value={forWhom}
					bind:this={forWhomEl}
				/>
				<datalist id="archive-names">
					{#each names as n (n)}<option value={n}></option>{/each}
				</datalist>
			</label>
		</div>
		<label>
			{t('archive.from')}
			<input maxlength="60" placeholder={t('archive.fromPlaceholder')} bind:value={from} />
			<span class="info small">{t('archive.fromHint')}</span>
		</label>
		<label>
			{t('poems.titleLabel')}
			<input maxlength="200" bind:value={title} />
		</label>
		<label>
			{t('poems.text')}
			<textarea required rows="14" maxlength="20000" class="poem-text" bind:value={text}></textarea>
		</label>
		<label>
			{t('poems.language')}
			<select
				value={language ?? ''}
				onchange={(e) => {
					const v = e.currentTarget.value;
					language = POEM_LANGUAGES.find((l) => l === v) ?? null;
				}}
			>
				<option value="">
					{detected
						? t('poems.languageAutoDetected', { language: LOCALE_NAMES[detected] })
						: t('poems.languageAuto')}
				</option>
				{#each POEM_LANGUAGES as l (l)}
					<option value={l}>{LOCALE_NAMES[l]}</option>
				{/each}
			</select>
		</label>

		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="buttons">
			<IconButton
				type="submit"
				variant="primary"
				icon="check"
				label={isNew ? t('archive.saveNext') : t('common.save')}
				disabled={busy || reading}
				aria-busy={busy}
			/>
		</div>
	</form>
{/if}

<style>
	.photo {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.photo label {
		align-self: flex-start;
		flex-direction: row;
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		cursor: pointer;
	}
	.photo input {
		display: none;
	}
	.two {
		display: flex;
		gap: 0.75rem;
	}
	.year {
		width: 6.5rem;
		flex-shrink: 0;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.poem-text {
		font-family: Georgia, 'Times New Roman', serif;
		font-size: 1.05rem;
		line-height: 1.5;
	}
	.small {
		font-size: 0.85rem;
		margin: 0;
		font-weight: 400;
	}
	.saved {
		margin: 0;
		color: var(--red);
		font-weight: 600;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
