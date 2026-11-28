# eSint v3

Family Sinterklaas app: remote name draw, household wishlists, shared gift overview, anonymous questions, countdown, reveal on pakjesavond and a poem archive.

Successor of [eSint-v2](https://github.com/haesena/eSint-v2) (Angular + Firebase, 2017).

## Stack

SvelteKit 3 (Svelte 5, TypeScript) built as a static, installable PWA, hosted on Firebase Hosting, with Firebase Auth, Firestore and Cloud Functions. Targets: web and Android (install from Chrome). See [docs, section 10](docs/TECHNICAL_DOCUMENTATION.md#10-recommendations-for-the-rewrite).

## Documentation

- [Technical documentation & rewrite requirements](docs/TECHNICAL_DOCUMENTATION.md): how v2 works (data model, rules, functions, screens, flows, known bugs) and the requirements for v3 (sections 10–11).

## Development

Requires Node 24 (see `.nvmrc`).

```sh
npm install
cp .env.example .env   # optional: only to use another Firebase project
npm run dev            # dev server
npm run check          # svelte-check (types)
npm run lint           # prettier + eslint
npm test               # unit tests (vitest)
npm run test:rules     # Firestore security rules tests (starts the emulator; needs Java)
npm run emulators      # local Auth + Firestore emulators (project demo-esint)
npm run dev:emulators  # dev server against those emulators: test sign-up/login without touching real data
npm run build          # static build into build/
```

## Deploy (Firebase Hosting)

Firebase project: `esint-4cc67` (linked in `.firebaserc`, web config defaults in `src/env.ts`).

Deploys run in GitHub Actions (`.github/workflows/ci.yml`):

- **Pull request** → checks, tests and build, then a temporary preview channel (link posted on the PR, expires after 7 days). Previews use the same Firebase project and data as the live site.
- **Push to `main`** → live deploy of Hosting + Firestore rules and indexes to https://esint-4cc67.web.app.

Requires the repository secret `FIREBASE_SERVICE_ACCOUNT` (JSON key of a service account with Firebase Hosting Admin, Firebase Rules Admin, Cloud Datastore Index Admin, Service Usage Consumer and Service Account User).

Manual deploy (needs `firebase login`): `npm run build && npx firebase-tools deploy --only hosting,firestore:rules,firestore:indexes`

## Languages

The app is available in Dutch, English, German and French. Texts live in `src/lib/i18n/` (`nl.ts` is the source); use `t('key')` in components. Add a key to `nl.ts` first. TypeScript then lists the other languages until they have it too, and `npm test` checks that the placeholders match.

## Admin tasks & v2 migration

GitHub → **Actions → Admin tasks → Run workflow**: `set-superadmin`, `remove-superadmin`, `migrate-dry-run`, `migrate-write`. Details in [docs §12](docs/TECHNICAL_DOCUMENTATION.md#12-migration-from-esint-v2-implemented).
