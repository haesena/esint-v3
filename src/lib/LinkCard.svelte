<script lang="ts">
	import type { LinkPreview } from './model';

	let {
		url,
		title,
		preview
	}: { url: string; title: string | null; preview: LinkPreview | undefined } = $props();

	let imageBroken = $state(false);
	const host = $derived.by(() => {
		try {
			return new URL(url).hostname.replace(/^www\./, '');
		} catch {
			return url;
		}
	});
	const heading = $derived(title || preview?.title || host);
	const showImage = $derived(Boolean(preview?.image) && !imageBroken);
</script>

<!-- External shop link, not an app route. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
	class="link-card"
	class:with-image={showImage}
	href={url}
	target="_blank"
	rel="noopener noreferrer"
>
	{#if showImage}
		<img
			src={preview?.image}
			alt=""
			loading="lazy"
			referrerpolicy="no-referrer"
			onerror={() => (imageBroken = true)}
		/>
	{/if}
	<span class="text">
		<span class="title">{heading}</span>
		<span class="site">{preview?.siteName || host}</span>
	</span>
</a>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	.link-card {
		display: flex;
		align-items: stretch;
		gap: 0.6rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		overflow: hidden;
		text-decoration: none;
		color: var(--text);
		background: var(--bg);
		min-height: 3rem;
	}
	img {
		width: 4.5rem;
		height: 4.5rem;
		object-fit: cover;
		flex-shrink: 0;
		background: #fff;
	}
	.text {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-width: 0;
		padding: 0.4rem 0.6rem;
	}
	.with-image .text {
		padding-left: 0;
	}
	.title {
		font-size: 0.9rem;
		font-weight: 600;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.site {
		font-size: 0.8rem;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
