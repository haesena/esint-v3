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
cp .env.example .env   # fill in the Firebase web app config
npm run dev            # dev server
npm run check          # svelte-check (types)
npm run lint           # prettier + eslint
npm test               # vitest
npm run build          # static build into build/
```

## Deploy (Firebase Hosting)

One-time: create a Firebase project, add a web app, then `firebase use --add` to link it (writes `.firebaserc`).

```sh
npm run build
firebase deploy --only hosting,firestore
```
