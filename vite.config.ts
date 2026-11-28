import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Static SPA for Firebase Hosting: every unknown path is served 200.html (see firebase.json).
			adapter: adapter({ fallback: '200.html' })
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'unit',
					environment: 'node',
					include: [
						'src/**/*.{test,spec}.{js,ts}',
						'scripts/**/*.spec.ts',
						'functions/src/**/*.spec.ts'
					],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			},
			{
				// Cloud Functions integration tests; need auth/firestore/functions emulators (npm run test:functions).
				test: {
					name: 'functions',
					environment: 'node',
					// Test files share one emulator database (and wipe it): run them one at a time.
					fileParallelism: false,
					include: ['tests/functions/**/*.test.ts'],
					testTimeout: 30_000
				}
			},
			{
				// Security rules tests; need the Firestore emulator (npm run test:rules).
				test: {
					name: 'rules',
					environment: 'node',
					// assertSucceeds/assertFails throw on failure instead of using expect().
					expect: { requireAssertions: false },
					include: ['tests/rules/**/*.test.ts'],
					testTimeout: 15_000
				}
			}
		]
	}
});
