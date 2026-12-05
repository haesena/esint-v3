# eSint v2 – Technical Documentation

> Reference for the **rewrite (eSint v3, SvelteKit PWA)**. Describes the existing Angular + Firebase application (last commit Oct 2017) as it actually behaves in the code, including quirks and bugs, so the rewrite can keep what works and fix what doesn't.

---

## 1. What the app does

eSint is a **Sinterklaas / gift wishlist manager** for families and friend groups.

- Users join one or more **groups** (e.g. "Family Haesen 2017").
- Inside a group, every member has a **wishlist** with **wishes** (name + optional link).
- Members browse each other's wishlists and **"take"** a wish – meaning "I'll buy this". Taken wishes are greyed out for everyone **except the wishlist owner**, so the surprise stays intact.
- Everything a user has taken appears in **My gifts**. Users can also add gifts manually (e.g. something not on any list).
- Wishlists can be **shared** (co-owned): e.g. a couple or a parent + young child maintain one list together.
- Users can **subscribe** to a wishlist and get **notifications** (in-app + web push) when wishes are added or changed.
- When a wish someone already took is **deleted** by its owner, the taker is notified ("Hopefully you did not already buy the gift…") and the gift is kept in their list.
- Edits to wishes keep an **edit history**, so gift-buyers can see what changed.

### Glossary

| Term                             | Meaning                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Group                            | A set of users that exchange gifts. Each user has exactly one _active group_ at a time.                                        |
| Wishlist                         | Per (group, user). Identified by the owner's user id.                                                                          |
| Wish                             | Entry on a wishlist.                                                                                                           |
| Taken flag                       | Marker that someone committed to buying a wish. Hidden from the list owner(s).                                                 |
| Gift                             | A buyer-side record: "I'm buying X for user Y". Either linked to a wish or added manually.                                     |
| Shared wishlist / reference list | A user who joins another user's list gets a `referenceId` pointing to that list; the target list records them in `sharedWith`. |
| Invite                           | A shareable link (`/invite/<id>`) to join a group or a shared wishlist.                                                        |
| Subscription                     | Opt-in to notifications for a specific wishlist.                                                                               |

---

## 2. Technology stack (current)

| Layer            | Technology                                                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend         | Angular 4.4, Angular Material 2 beta 12, Angular Flex Layout, RxJS 5, Font Awesome 4 (gift icon)                                                                                             |
| Firebase SDK     | `firebase` 4.1.3, `angularfire2` 4.0.0-rc.1, `angularfire2-offline` 4.3.1 (offline cache for reads)                                                                                          |
| Backend          | Firebase **Realtime Database** (RTDB), Firebase **Auth**, Firebase **Cloud Functions** (Node 6, `firebase-functions` 0.7), Firebase **Cloud Messaging** (FCM web push), Firebase **Hosting** |
| PWA              | `sw-precache` generated service worker, web manifest (standalone, portrait, theme `#f44336`), `firebase-messaging-sw.js`                                                                     |
| CI/CD            | Travis CI: on `master` → `ng build --prod --aot` → precache → `firebase deploy` (token in `$FIREBASE_TOKEN`)                                                                                 |
| Firebase project | `esint-v2` (`https://esint-v2.firebaseio.com`, hosting `esint-v2.firebaseapp.com`)                                                                                                           |

There is **no custom backend**: the client writes straight to RTDB; security rules enforce access, Cloud Functions handle side effects (notifications, history, cleanup).

### Source layout

```
src/app/
  app.component.*            Shell: sidenav + toolbar + router outlet, push-permission prompt
  configuration.ts           Global mutable state (userId, activeGroup, invite, pageTitle, loading)
  models/                    Group, Invite, User, Wish (loose TS classes)
  routing/                   Routes + guards (AuthGuard, ActiveGroupGuard, InviteGuard)
  services/
    authentication/auth.service.ts
    firebase/{user,groups,wishlists,gifts,invites,notifications}.service.ts
  components/
    login/                   login (social), email login, signup
    pages/                   start, manage-groups, edit-group, my-list, wishlist, my-gifts,
                             edit-wish, edit-gift, notifications, settings, invite
    forms/                   *-display and *-form presentational components
    partials/                group-select, list-select (sidebar), confirm/invite/edit-history dialogs
functions/index.js           Cloud Functions
database.rules.json          RTDB security rules
```

---

## 3. Data model (Firebase Realtime Database)

All ids are Firebase push ids (`-Kv…`) except user ids (Firebase Auth `uid`).

```jsonc
{
  "users": {
    "<uid>": {
      "uid": "<uid>",
      "displayName": "Alice",            // from auth provider or email; user-editable in Settings
      "photoUrl": "https://…",           // from providerData[0].photoURL, default 'assets/images/user-default.png'
      "activeGroup": "<gid>",            // currently selected group (absent = none)
      "groups": { "<gid>": "creator" | "invite" },  // membership index (role in group)
      "notificationCount": 3             // unread badge counter; incremented by Cloud Function, reset to 0 when opening Notifications
    }
  },

  "groups": {
    "<gid>": {
      "name": "Family 2017",
      "description": "optional text",
      "users": { "<uid>": "creator" | "invite" }   // members; 'creator' = admin rights
    }
  },

  "wishlists": {
    "<gid>": {
      "<ownerUid>": {                     // wishlist id == owner uid
        "name": "Alice's wishlist",
        "referenceId": "<otherUid>",      // ONLY set if this user joined someone else's list.
                                          // Then this node is just a pointer; real list is wishlists/<gid>/<otherUid>
        "sharedWith": { "<uid>": true },  // co-owners who joined this list
        "subscriptions": { "<uid>": true|false },  // who wants notifications for this list
        "wishes": {
          "<wid>": {
            "name": "Lego set",
            "linkURL": "http://…",        // 'http://' auto-prefixed if missing
            "linkTitle": "Shop name",
            "userId": "<uid>"             // who created/last saved the wish (owner or co-owner)
          }
        },
        "wishHistory": {                  // written only by Cloud Function wishChanged
          "<wid>": {
            "<pushId>": { …previous wish fields…, "timestamp": "ISO-8601" }
          }
        }
      }
    }
  },

  "takenFlag": {
    "<gid>": { "<listOwnerUid>": { "<wid>": true } }
  },

  "gifts": {                              // buyer-side, private to the buyer
    "<gid>": {
      "<buyerUid>": {
        "<giftId>": {
          // A) taken from a wish:
          "wish": "<wid>", "user": "<listOwnerUid>",
          // B) manually added:
          "name": "Book", "user": "<recipientUid>", "manualAdd": true,
          // C) wish was deleted by its owner after being taken (set by Cloud Function):
          "name": "Lego set", "user": "<listOwnerUid>", "deletedByUser": true
        }
      }
    }
  },

  "invites": {
    "<inviteId>": {
      "type": "group" | "list",
      "user": "<inviterUid>", "userName": "Alice",
      "group": "<gid>",       "groupName": "Family 2017",
      "list": "<listOwnerUid>", "listName": "Alice's wishlist"   // only for type 'list'
    }
  },

  "notifications": {
    "<uid>": {
      "<nid>": {
        "title": "Family 2017 - New wish",
        "msg": "Bob added a new wish: Lego set!",
        "refUser": "<uid of actor>",      // used for avatar
        "seen": false,
        "time": "ISO-8601",
        "messageId": "…"                  // FCM message id, set after push send
      }
    }
  },

  "fcmTokens": {
    "<uid>": { "<deviceKey>": "<fcm token>" }   // deviceKey stored in browser localStorage 'fcmDeviceKey'
  },

  "deleteFlag": { }                       // defined in rules but UNUSED in code
}
```

### Important modelling notes

- **Group-scoped everything.** Wishlists, taken flags and gifts are all partitioned by group id. The same user has a separate wishlist per group.
- **Wishlist id = owner uid.** Resolving "my list" requires reading `wishlists/<gid>/<uid>/referenceId`; if set, the effective list is `wishlists/<gid>/<referenceId>` (see `WishlistsService.getWishlistId`). Lists that have a `referenceId` are hidden from the sidebar.
- **Two-sided denormalisation.** Membership is stored in both `users/<uid>/groups` and `groups/<gid>/users`; shared lists in both `referenceId` and `sharedWith`; takes in both `takenFlag` and `gifts`. The client writes both sides with separate, non-atomic writes.
- `Wish.taken`, `Wish.history`, `Gift.userObj`, `Group.users[]` are **client-side joins** attached at read time, not stored.
- `Wish.deleted` is styled in the UI but never written anywhere.

---

## 4. Security rules (`database.rules.json`) – summary

| Path                  | Read                                                          | Write                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `groups/$gid`         | members, or users having `$gid` in their `users/<uid>/groups` | new group; deleting an empty group; **creator** anything; a member removing themself; a non-member adding themself with role `'invite'`                                                                                                          |
| `users/$uid`          | any authenticated user                                        | only self                                                                                                                                                                                                                                        |
| `invites`             | **public** (`true`)                                           | any authenticated user (the stricter child rule is ineffective, see §9)                                                                                                                                                                          |
| `wishlists/$gid`      | group members                                                 | per child: `name`, `wishes` → owner or co-owner (whose `referenceId` == `$userId`); `referenceId` → owner, or the list it points to (to kick); `subscriptions/$s` → `$s` only; `sharedWith/$u` → `$u` or list owner. `wishHistory` → server only |
| `takenFlag/$gid/$uid` | group members, **except** the list owner and their co-owners  | same                                                                                                                                                                                                                                             |
| `gifts/$gid/$uid`     | only `$uid` (and must be group member)                        | same                                                                                                                                                                                                                                             |
| `notifications/$uid`  | self                                                          | self                                                                                                                                                                                                                                             |
| `fcmTokens/$uid`      | self                                                          | self                                                                                                                                                                                                                                             |

The **key privacy invariant** the rewrite must preserve: _a list owner (and anyone sharing that list) must never be able to see which of their wishes are taken or who bought what._

---

## 5. Cloud Functions (`functions/index.js`)

All are RTDB triggers (old `event` API, pre firebase-functions 1.0).

| Function          | Trigger                                       | Behaviour                                                                                                                                                                                                                                                |
| ----------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wishInserted`    | `onCreate wishlists/{gid}/{uid}/wishes/{wid}` | `notifyWishEvent(..., 'insert')`                                                                                                                                                                                                                         |
| `wishChanged`     | `onUpdate` same path                          | Pushes the **previous** wish (with `timestamp = now`) to `wishlists/{gid}/{uid}/wishHistory/{wid}`, then `notifyWishEvent(..., 'update')`                                                                                                                |
| `wishDeleted`     | `onDelete` same path                          | If a `takenFlag` exists: find buyer by scanning `gifts/{gid}/*/*` for `wish == wid`; replace that gift with `{user, name, deletedByUser: true}`; remove taken flag; notify buyer "… deleted the wish "X". Hopefully you did not already buy the gift..." |
| `userJoinedGroup` | `onCreate groups/{gid}/users/{uid}`           | Notifies all other group members "X joined the group Y!" (a second, dead code block after `return` is unreachable and references an undefined `wish`)                                                                                                    |
| `userLeftGroup`   | `onDelete groups/{gid}/users/{uid}`           | Removes all the user's gifts in that group (and the corresponding taken flags), removes their `sharedWith` entry on a referenced list, and deletes `wishlists/{gid}/{uid}` (which in turn fires `wishDeleted` for each wish)                             |
| `fcmSend`         | `onCreate notifications/{uid}/{nid}`          | Increments `users/{uid}/notificationCount`, sends FCM push to every token in `fcmTokens/{uid}` with title/body, badge = count, icon = actor's photo, `click_action` = `https://esint-v2.firebaseapp.com/notifications/`; stores `messageId`              |

`notifyWishEvent(gid, listId, actorUid, action, wishName)` writes a notification to:

1. every uid in `subscriptions` with value `true` – "Bob added a new wish: X!" / "Bob updated a wish: X!"
2. every co-owner in `sharedWith` except the actor – "… to your shared wishlist …"
3. the list owner, if the actor is not the owner (co-owner edited).

Notification title format: `"<group name> - New wish" | "Wish updated" | "Wish deleted" | "New user"`.

---

## 6. Authentication & session

- Providers: **Google** (popup), **Facebook** (popup), **Email/password** (login + signup). No password reset, no email verification.
- On login (`AuthService.setLoggedIn` → `UserService.setUser`):
  - Builds a user record: `uid`, `photoUrl` (provider photo or default), `displayName` (provider name or email).
  - Subscribes to `users/<uid>`; DB `displayName` wins over provider name (so the user-edited name persists); writes the merged record back on **every** emission.
  - Loads `activeGroup` into the global `Configuration`.
- **Pending invite**: if the user opened `/invite/<id>` while logged out, the invite is kept in `Configuration.invite` and after login they are redirected back to `/invite/<id>` instead of `/start`.
- When running as installed PWA (`display-mode: standalone`) the page reloads after login (workaround).
- Logout: `signOut()` → `/login`.
- README notes: the Identity Toolkit API must be enabled in GCP for token refresh; the service worker must not intercept `/__/auth/**` for OAuth popups.

---

## 7. Screens & routes

Guards: **Auth** = must be logged in (else `/login`); **Group** = must have an active group; **Invite** = resolves invite into config (always passes).

| Route                               | Guard      | Screen                                                                                                                                                                                                                                                                                                                                                                   | Main actions                               |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| `/login`                            | –          | Logo, intro text, buttons _Login with Facebook_, _Login with Google_, _Email_. Shows auth error card.                                                                                                                                                                                                                                                                    | Social login                               |
| `/login-email`                      | –          | Email + password form, link to signup                                                                                                                                                                                                                                                                                                                                    | Email login                                |
| `/signup`                           | –          | Email + password form                                                                                                                                                                                                                                                                                                                                                    | Create account                             |
| `/invite/:inviteId`                 | Invite     | Shows "X invited you to join the group Y" or "…to join his wishlist L for the group G"; _JOIN!_ or _LOG IN!_; or "already part of…" / "Invalid invite"                                                                                                                                                                                                                   | Join group / join list                     |
| `/start` (default, `**` fallback)   | Auth       | Welcome "Hello <name>", active group name, or "You're in no groups yet – create a new group"                                                                                                                                                                                                                                                                             | –                                          |
| `/manage-groups`                    | Auth       | Card per group: name, description, member list (avatar + name); buttons _LEAVE_, and for creator _EDIT_, _INVITE_                                                                                                                                                                                                                                                        | Leave (confirm), invite (dialog with link) |
| `/edit-group/:gid` (`new` = create) | Auth       | Name + description form                                                                                                                                                                                                                                                                                                                                                  | Create / save                              |
| `/settings`                         | Auth       | Editable display name, toggle _Activate push notifications_, _LOG OUT_                                                                                                                                                                                                                                                                                                   |                                            |
| `/notifications`                    | Auth       | Toolbar with _DELETE_ → _DELETE ALL_ / _DONE_; cards sorted newest first (avatar, NEW badge, title, `dd.MM.y HH:mm`, message, _MARK AS READ_, _DELETE_). Opening resets badge counter.                                                                                                                                                                                   |                                            |
| `/my-list`                          | Auth+Group | Toolbar with list name (tap to edit) and menu: _Edit Name_, _Invite_ (owner only), _Leave_ (co-owner only), _Remove users_ (owner, submenu of co-owners). If shared: "This is a shared wishlist" + members. Wishes with menu _Edit_ / _Delete_ (confirm: "Another user may already have marked this wish as taken…"), "wish edited" link → history dialog. _ADD_ button. |                                            |
| `/edit-wish/:wid` (`new`)           | Auth+Group | Fields: Wish, Link, Link Title; SAVE / CANCEL                                                                                                                                                                                                                                                                                                                            |                                            |
| `/wishlist/:lid`                    | Auth+Group | Another member's list. Taken wishes styled as taken; gift icon to take; trash icon to untake (only on wishes _I_ took); "wish edited" history link; toggle _SUBSCRIBE TO THIS WISHLIST_ (snackbar confirmation)                                                                                                                                                          | Take / untake / subscribe                  |
| `/my-gifts`                         | Auth+Group | List of gifts: name, "For <user>", tags "(added manually)" / "(wish deleted by X)"; menu _Edit_ (manual or deleted only) / _Delete_. _ADD_ button.                                                                                                                                                                                                                       |                                            |
| `/edit-gift/:gid` (`new`)           | Auth+Group | Gift name + "For user" dropdown of group members (with avatars)                                                                                                                                                                                                                                                                                                          |                                            |

### App shell

- **Sidenav** (permanent `side` mode on width > 768px, overlay `over` mode otherwise):
  - Header "eSint" (→ `/start`)
  - **Group selector**: current group name with expand arrow → other groups (switch = set active group + go to `/start`), _New group_, _Manage groups_. With no groups: only _New group_.
  - **List selector** (if active group): _my list_ (with co-owner avatars), _My gifts_, then every other member's wishlist (avatar + collaborator avatars + list name). Lists that are pointers (`referenceId`) are hidden.
  - _Notifications_ with unread badge.
- **Toolbar**: menu button (mobile), page title, notification badge button, avatar → `/settings`.
- Indeterminate progress bar while user record loads.
- First login: confirm dialog "Do you want to turn on push notifications for eSint?" (asked once, remembered in localStorage).
- Broken avatar images fall back to `assets/images/user-default.png`.
- Theme: Material **red** primary/accent, light theme. Font: Roboto + Material Icons.

---

## 8. Core flows (exact write sequences)

### Create group (`EditGroupComponent.saveGroup`, new)

1. `push groups/` `{name, description, users: {<me>: 'creator'}}` → `gid`
2. `users/<me>/groups/<gid> = 'creator'`
3. set active group: `users/<me>` update `{activeGroup: gid, …}`
4. `wishlists/<gid>/<me>` update `{name: "<displayName>'s wishlist"}`
5. navigate `/start`

### Invite to group (creator only)

- Find existing invite with `type=='group' && group==gid` (client downloads **all** invites and filters), else push new one.
- Dialog shows `<origin>/invite/<inviteId>`.

### Accept group invite

1. `users/<me>/groups/<gid> = 'invite'`
2. `groups/<gid>/users/<me> = 'invite'` (allowed by rule for non-members) → triggers `userJoinedGroup`
3. set active group, create own wishlist `"<name>'s wishlist"`
4. navigate `/start`
   If already a member: "You're already part of the group…".

### Invite to / join shared wishlist

- Owner (not co-owner) creates a `type:'list'` invite from _My list → Invite_.
- Accepting:
  1. If not in group → join group as above; else set active group.
  2. If the user already has wishes in their own list → confirm "merge these wishes into the wishlist you are joining?"
  3. `wishlists/<gid>/<me>/referenceId = <listOwner>`; `wishlists/<gid>/<listOwner>/sharedWith/<me> = true`; remove own subscription on that list.
  4. Delete gifts the user had **taken** from that list (non-manual) + their taken flags – so the new co-owner doesn't spoil anything.
  5. If merging: copy each own wish into the target list, then delete own `wishes` node.
  6. navigate `/my-list`.
- Already joined → "The wishlist L is already your wishlist."
- **Leave shared list** (co-owner) / **remove user** (owner): remove `sharedWith/<uid>` and `wishlists/<gid>/<uid>/referenceId`. The user falls back to their own (possibly empty) list.

### Add / edit / delete wish

- Saves to the _effective_ list (owner's list if I'm a co-owner); sets `userId = me`.
- Insert → `wishInserted`; update → `wishChanged` (history + notifications); delete → `wishDeleted`.

### Take / untake wish

- Take: `takenFlag/<gid>/<listOwner>/<wid> = true` + `push gifts/<gid>/<me>` `{wish, user: listOwner}`.
- Untake (only shown for wishes in my gifts): remove taken flag + remove my gift(s) with `wish == wid`.

### Gifts

- Manual add/edit: `{name, user, manualAdd: true}`; requires a recipient.
- Delete gift: if linked to a wish, also remove the taken flag (wish becomes available again).
- My gifts view resolves name from the wish (linked gifts) and recipient from `users/<user>`.

### Leave group

- Confirm → remove `groups/<gid>/users/<me>` (or the whole group if I'm the last member) → triggers `userLeftGroup` cleanup.
- Remove `users/<me>/groups/<gid>`; active group becomes the first remaining group or none.

### Push notifications

- Settings toggle / first-login prompt → `messaging.requestPermission()` → `getToken()` → stored at `fcmTokens/<me>/<deviceKey>` (deviceKey persisted in localStorage). Token refresh updates the same key.
- Turning the toggle **off does nothing** (token is not removed).

---

## 9. Known bugs, quirks & tech debt (fix in rewrite)

**Security**

1. `invites` is world-readable and writable by any authenticated user (child rule `!data.exists() && data.child('user')…` can never be true, and the parent `.write: auth !== null` grants it anyway). Anyone can overwrite invites.
2. Anyone who knows a group id can add themselves to a group with role `invite` – and the same rule lets them rewrite the group's name/description in that write.
3. All `users/*` profiles are readable by any logged-in user.
4. Firebase config (API key) is committed – normal for Firebase web, but restrict the key in GCP.

**Correctness** 5. Multi-path operations (create group, join, take wish, leave) are separate writes – partial failures leave inconsistent data. Use multi-path `update()` or batched writes / transactions. 6. `getInviteForGroup/List` passes an invalid query, so it downloads **every invite** and filters client-side. 7. `removeUserFromGroup` / `removeGroupFromUser` subscribe to live lists without `take(1)` → can re-run removals on later changes. 8. Many nested `subscribe()` calls inside `map()` (client joins) – never unsubscribed, leaking listeners. 9. `incrementUserNotificationCount` is read-then-write (not a transaction) → race conditions. 10. `fcmSend` hard-codes the production URL; badge counts only increase until the Notifications page is opened. 11. `wishDeleted` scans the entire `gifts/<gid>` tree to find the buyer. 12. `userJoinedGroup` contains unreachable code. 13. `deleteFlag` path and `Wish.deleted` are unused. 14. Texts are English-only, hard-coded, and assume male pronoun ("join his wishlist", "He may even already have bought the gift"). 15. Disabling push in Settings has no effect. 16. No validation (empty group/wish names allowed), no password reset, no account deletion. 17. Stack is EOL (Angular 4, Node 6 functions, firebase-functions 0.7 `event` API).

---

## 10. Recommendations for the rewrite

**Decision (Nov 2026): SvelteKit, built as an installable PWA, hosted on Firebase.** Targets are the web and Android (installed from Chrome via "Install app"); no iOS, no Play Store. Flutter was considered; a PWA wins here because it is one artifact for web and Android, needs no store review, and invite links are plain URLs. If a Play Store listing is ever wanted, the same PWA can be wrapped as a Trusted Web Activity.

### Stack

| Concern         | Choice                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework       | SvelteKit 3 + Svelte 5 (runes), TypeScript                                                                                                                                                                                                                                                                                                                                                                  |
| Rendering       | `@sveltejs/adapter-static` with `fallback: '200.html'`, `ssr = false` – a pure client-side SPA; Firebase Hosting rewrites `**` → `/200.html`                                                                                                                                                                                                                                                                |
| Hosting         | Firebase Hosting (same model as v2: upload the `build/` folder)                                                                                                                                                                                                                                                                                                                                             |
| Auth            | Firebase Auth (`firebase/auth`): Google + email/password (+ password reset). Facebook optional                                                                                                                                                                                                                                                                                                              |
| Data            | Cloud Firestore with persistent local cache (offline reads)                                                                                                                                                                                                                                                                                                                                                 |
| Backend logic   | Cloud Functions v2 (TypeScript, Node 24, region `europe-west1`): draw, reveal, notification fan-out, push, cleanup. Requires the Blaze plan (≈ €0 at family scale; set a budget alert)                                                                                                                                                                                                                      |
| Push            | Firebase Cloud Messaging web push (`firebase/messaging` + `firebase-messaging-sw.js`); works on Android Chrome for installed and non-installed PWAs                                                                                                                                                                                                                                                         |
| PWA             | `static/manifest.webmanifest` + SvelteKit service worker (`src/service-worker/`). The service worker must ignore `/__/*` (Firebase auth handler) – see v2 README                                                                                                                                                                                                                                            |
| State           | Svelte 5 runes + small stores wrapping Firestore `onSnapshot` listeners (unsubscribe on destroy – fixes v2 listener leaks)                                                                                                                                                                                                                                                                                  |
| Routing         | SvelteKit file-based routes; invite links `/invite/[id]` are normal URLs                                                                                                                                                                                                                                                                                                                                    |
| i18n            | Dutch, English, German, French. Own lightweight module `src/lib/i18n/` (`t('key', { params })`, `formatDate`); texts per language in `nl.ts` (source), `en.ts`, `de.ts`, `fr.ts`. Language: saved choice → browser language → English. The choice is stored on `users/{uid}.language` and follows the account to other devices. Unit tests check every language has every key and the same `{placeholders}` |
| Tests / quality | Vitest (unit), Firebase Emulator Suite for rules + functions tests, Prettier + ESLint, `svelte-check`                                                                                                                                                                                                                                                                                                       |
| CI/CD           | GitHub Actions: lint + check + test on PR; deploy to Firebase Hosting (preview channel per PR, live on `main`) using a service-account secret                                                                                                                                                                                                                                                               |

### Proposed Firestore model

```
users/{uid}                       displayName, photoUrl, activeGroupId, unreadCount, fcmTokens[]
groups/{gid}                      name, description, ownerId, memberIds[], roles{uid: 'admin'|'member'}, createdAt
groups/{gid}/wishlists/{lid}      name, ownerIds[] (supports sharing natively), subscriberIds[]
groups/{gid}/wishlists/{lid}/wishes/{wid}
                                  name, url, urlTitle, createdBy, updatedBy, createdAt, updatedAt
groups/{gid}/wishlists/{lid}/wishes/{wid}/history/{hid}   snapshot + changedAt  (function-written)
groups/{gid}/claims/{wid}         buyerId, wishlistId, createdAt     // replaces takenFlag; NOT readable by list owners
users/{uid}/gifts/{giftId}        groupId, recipientId, wishRef?, name, manual, wishDeleted
users/{uid}/notifications/{nid}   type, title, body, actorId, groupId, seen, createdAt
invites/{inviteId}                type, groupId, wishlistId?, createdBy, createdAt, expiresAt?
```

Key changes vs. today:

- **`ownerIds[]` on a wishlist** replaces the `referenceId` / `sharedWith` pointer pair – far simpler join/leave/merge.
- Keep **claims separate from wishes** so security rules can hide them from owners (Firestore rules can't hide individual fields). Rule: readable if member of group **and** `request.auth.uid not in wishlist.ownerIds`.
- Do take/untake as a **transaction** (create claim only if none exists → prevents two people buying the same wish).
- Store notification **type + params** rather than English text; render localised in the app and in the push payload.
- Invite acceptance via a callable Cloud Function (validates invite, adds member atomically) instead of permissive rules.
- Keep Cloud Functions for: wish history, notification fan-out, push sending, wish-deleted handling, member-left cleanup. Use `unreadCount` via `FieldValue.increment`.

### Feature checklist (parity)

- [ ] Login: Google, Facebook (optional), email/password (+ password reset)
- [ ] Editable display name, avatar from provider, default avatar
- [ ] Groups: create, edit (admin), invite link (admin), join via link, leave (delete group when last member), switch active group
- [ ] Auto-create own wishlist named "<name>'s wishlist" on joining a group; rename list
- [ ] Wishes: add / edit / delete (confirm), link with optional title, auto `http://` prefix
- [ ] Wish edit history view
- [ ] Browse other members' lists; take / untake; taken state invisible to owner(s)
- [ ] My gifts: linked + manual gifts, edit manual, delete (releases claim), "wish deleted by X" state
- [ ] Shared wishlists: invite, join (with optional merge of existing wishes and release of own claims on that list), leave, remove co-owner
- [ ] Subscribe/unsubscribe to a wishlist
- [ ] Notifications: new wish, wish updated, wish deleted (to buyer), user joined group; list, mark read, delete, delete all, unread badge
- [ ] Push notifications with opt-in/out (actually remove token on opt-out)
- [ ] Responsive layout: drawer on phone, permanent side nav on tablet/web

### Data migration (if keeping existing users)

A one-off Node/Admin-SDK script can export the RTDB JSON and map:
`groups/*` → `groups`, `wishlists/<gid>/<uid>` (non-pointer) → `groups/<gid>/wishlists/<uid>` with `ownerIds = [uid, ...sharedWith]`, `takenFlag` + `gifts` → `claims` + `users/*/gifts`, `wishHistory` → `history`, `notifications` → `users/*/notifications`. Auth users stay in Firebase Auth if the same project is reused.

---

## 11. Product requirements for the rewrite (our family)

Context: 4 siblings (30s, some with partners) + parents. We **draw names**, but the hard part has always been finding a moment when everyone is together to do it. The rewrite should make the draw remote and the rest of the season self-service.

### 11.1 Gift rules: "everyone + drawn extra"

Each year's event combines two layers:

1. **Everyone gives to everyone** – a (small) gift for every other participant.
2. **Drawn recipient gets extra** – for the person or couple you drew, either **two gifts** or **one bigger gift** (chosen per year).

Event settings:

| Setting         | Example                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `title`         | Sinterklaas 2026                                                                                                                |
| `celebrationAt` | the actual evening we get together (not necessarily 5 Dec)                                                                      |
| `drawUnit`      | `household` (default; a couple is one unit for giving **and** receiving – see 11.2a). `person` kept as option for other groups. |
| `everyoneGift`  | on/off + budget (e.g. €15)                                                                                                      |
| `drawnExtra`    | `twoGifts` or `biggerGift` + budget (e.g. €50)                                                                                  |
| `exclusions`    | can't draw own household; optional: not the same as last year (or last N years)                                                 |
| `revealMode`    | see 11.4                                                                                                                        |

Because everyone buys for everyone, the existing **"taken" mechanism stays essential** (avoid duplicate gifts across 5+ buyers). New: when a wish is claimed by the drawer it can be marked as the "drawn gift", so the history/reveal shows which gift was the extra one.

### 11.2a Households: a couple is one gift-giving entity

**Decision:** each couple acts as **one entity** for giving and receiving. Single participants are a household of one.

The main pain point of the old app: gifts were stored per _buyer user_ (`gifts/<gid>/<uid>`), so partners could not see what the other had taken, leading to double purchases and coordination via chat. In the rewrite, **everything buyer-side belongs to the household, not to the user**:

| Concern               | Rule                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claims / taken gifts  | Stored with `buyerHouseholdId` (+ `claimedBy` uid for info). Both partners see all claims of their household and can untake / edit them.                                  |
| My gifts overview     | Becomes **"Our gifts"**: per recipient household, what we already have, budget spent vs. budget, drawn extra gift(s) marked.                                              |
| Draw assignment       | Readable by **both** members of the giving household.                                                                                                                     |
| Poems                 | **Co-authored** by the household: one shared poem document both partners can edit (see 11.5).                                                                             |
| Anonymous questions   | Asked on behalf of the household; answers visible to all other households.                                                                                                |
| Wishlist (receiving)  | One wishlist per household (`ownerIds` = both partners). Each wish has an optional `forMemberId` ("for Anna", "for Tom", or "for both"). Both partners can edit the list. |
| Privacy               | A household can never read claims, questions-askers, or poems aimed at itself until reveal.                                                                               |
| Checklist / countdown | Shared progress per household ("gifts bought 5/6, surprise ✓, poem ✏️").                                                                                                  |

Household membership changes (new partner, separation) are managed by the group admin; history keeps the household as it was in that year's event.

### 11.2 Remote name draw

- Admin adds households/people and exclusions, presses **Draw**.
- The draw runs in a **Cloud Function** (random, retried until all constraints are satisfied); results are stored where only the drawer can read their own assignment. Nobody – including the admin – can see the full result in the app or database rules.
- Each participant gets a push notification: "You've drawn someone! Open eSint to see who." The app shows a small **reveal animation** of the name.
- Re-draw only allowed before anyone has viewed their result (or with consent of all).
- Previous years' assignments are kept (hidden until revealed) to support "not the same as last year".

### 11.3 Anonymous questions

- On any wish or wishlist, a participant can ask a question ("Which size?", "Which colour?").
- The recipient sees the question **without the asker's name** and answers it.
- The answer is visible to **all other participants** (not just the asker), since everyone buys for everyone.
- The asker's identity is stored server-side only (separate collection not readable by clients; written via callable function) and may be shown at reveal time depending on `revealMode`.

### 11.4 Countdown & the evening

- Home screen shows a **countdown** to `celebrationAt`, plus a checklist for me: gifts bought per recipient, drawn gift(s) bought, surprise made, poem written.
- Optional **date poll** to pick the evening (the hardest part of the year), with the winning date becoming `celebrationAt`.
- **Reveal modes** (chosen per event):
  - `none` – stay secret forever.
  - `drawOnly` – reveal who drew whom.
  - `everything` – reveal who drew whom, who bought which gift, and who asked which question.
  - `stepByStep` – during the evening an "evening mode" lets each recipient tap a gift/poem to reveal its giver, one by one, as gifts are opened.
- Reveal is triggered by the admin ("Start pakjesavond") or automatically at `celebrationAt`, never earlier. The reveal is executed by a Cloud Function copying the hidden data into readable documents.

### 11.5 Poems (gedichten)

- Write the poem in the app, attached to the drawn recipient (or to any gift). Drafts are private to the **giving household**: both partners edit the same poem together (live, last-write-wins per stanza is sufficient; show who is editing).
- Signed as **"Sint"** until revealed; the real author is shown according to `revealMode`.
- **Reading mode** on the evening: large text, one stanza at a time, to read aloud.
- After the evening the poems go into a **poem archive**: browse per year and per person ("all poems ever written to Mama"). Optional photo of the surprise attached to the poem.
- Optional later: rhyme helper / AI suggestions.

### 11.6 Firestore additions (on top of §10)

```
groups/{gid}/households/{hid}             name, memberIds[]   // single person = household of one
groups/{gid}/events/{eid}                 title, celebrationAt, drawUnit, everyoneGift{}, drawnExtra{},
                                          exclusions[], revealMode, status (setup|drawn|revealed|archived)
groups/{gid}/events/{eid}/assignments/{giverUnitId}
                                          receiverUnitId        // read: only members of giverUnit; write: functions only
groups/{gid}/events/{eid}/questions/{qid} wishId?, recipientId, text, answer, createdAt
                                          // read: everyone; recipient may update `answer` only
_private/questionAskers/{qid}             askerId               // no client access
groups/{gid}/events/{eid}/poems/{pid}     authorId (hidden field → stored in _private until reveal),
                                          recipientUnitId, text, photoUrl?, status (draft|final)
groups/{gid}/events/{eid}/reveal/{doc}    populated by the reveal function
```

Claims (`claims/{wid}`) gain `eventId`, `isDrawnGift: bool`, `buyerHouseholdId` and `claimedBy`. The per-user `users/{uid}/gifts` collection from §10 is replaced by household-owned gifts:

```
groups/{gid}/events/{eid}/gifts/{giftId}  buyerHouseholdId, recipientHouseholdId, wishRef?, name, manual,
                                          isDrawnGift, price?, status (idea|bought|wrapped), claimedBy
                                          // read/write: members of buyerHouseholdId only
```

Poems: `authorHouseholdId` (hidden until reveal), `lastEditedBy`.
Security rules check membership with `request.auth.uid in get(/households/$(hid)).data.memberIds`; consider mirroring `householdId` into a custom claim or `users/{uid}` to keep rules cheap.

### 11.7 Open points

- Is the "everyone" gift tied to a wishlist, or usually a free choice (then manual gifts matter more)?
- ~~Couple draws/receives as one unit?~~ **Decided: yes, household is the unit (11.2a).**
- Should the per-wish `forMemberId` be mandatory, or is one mixed household list fine?
- Budget per household or per person in a household (e.g. €15 per person ⇒ €30 for a couple)?

---

## 12. Migration from eSint v2 (implemented)

**Decision (Nov 2026):** people and login accounts are separate. Everything in a group refers to a **member**; a member can be linked to a login account (`uid`) or not (yet). The v2 data is migrated into members without an account; a **superadmin** then links each v2 person to the account they log in with in v3. No Firebase Auth import is needed, and people can log in however they like (Google or e-mail).

### Firestore structure (v3)

```
users/{uid}                                  displayName, photoUrl, createdAt, updatedAt
users/{uid}/private/account                  email (readable by the user and the superadmin only)
groups/{gid}                                 name, description, accounts { uid: memberId }, legacy
groups/{gid}/members/{mid}                   displayName, photoUrl, role (admin|member), householdId,
                                             uid (linked account or null), legacyUid (v2 uid)
groups/{gid}/households/{hid}                name, listName, memberIds[]
groups/{gid}/households/{hid}/wishes/{wid}   name, url, urlTitle, createdBy (memberId)
  .../wishes/{wid}/history/{id}              name, url, urlTitle, changedAt
groups/{gid}/events/{eid}                    title, status, legacy
groups/{gid}/events/{eid}/gifts/{id}         buyerHouseholdId, recipientHouseholdId, wishId, name, manual, deletedByOwner
groups/{gid}/events/{eid}/claims/{wishId}    recipientHouseholdId, wishId
```

`groups/{gid}.accounts` is the index the security rules use to answer "is this account a member, and which member?".

**Linking members to accounts** (_Beheer → Leden koppelen_, superadmin; `src/lib/admin.ts`): members are grouped per person by `legacyUid` across all groups. `linkPerson` links all of that person's memberships to one account in one batch, and refuses if the account is already another member in one of those groups. People who claimed a personal invite link in one group are linked there only. They show up under _Nog niet in alle groepen gekoppeld_, with a button to link their other (old) groups to the same account, per person or for everyone at once. When linking someone who isn't linked anywhere, accounts already in use can be chosen too (e.g. someone who joined with a group invite as a new member).

### v2 → v3 mapping (`scripts/migrate/transform.ts`)

| v2 (Realtime Database)                                             | v3                                                                                                                                                     | ID             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| `groups/{gid}`                                                     | `groups/{gid}`                                                                                                                                         | same           |
| `groups/{gid}/users {uid: creator\|invite}`                        | `members/{uid}` with role admin\|member, `uid: null`, `legacyUid`                                                                                      | v2 uid         |
| `users/{uid}` (name, photo)                                        | copied onto each member (relative default image dropped)                                                                                               | –              |
| `wishlists/{gid}/{owner}` + co-owners (`referenceId`/`sharedWith`) | one **household** (owner first)                                                                                                                        | owner uid      |
| people without a shared list                                       | household of one                                                                                                                                       | their uid      |
| `wishes/{wid}` (`linkURL`, `linkTitle`, `userId`)                  | `households/{hid}/wishes/{wid}` (`url` normalised to http(s), `createdBy`)                                                                             | same           |
| `wishHistory/{wid}/{id}`                                           | `wishes/{wid}/history/{id}`                                                                                                                            | same           |
| `gifts/{gid}/{buyer}/{id}`                                         | `events/sint/gifts/{wishId}` (gift for a wish; bought twice → second keeps `{id}`, not tied to the wish) or `{id}`, owned by the buyer's **household** | wish id / same |
| `takenFlag/{gid}/{owner}/{wid}`                                    | `events/sint/claims/{wid}` (only for wishes that still exist)                                                                                          | wish id        |
| `invites`, `notifications`, `fcmTokens`, `subscriptions`           | not migrated                                                                                                                                           | –              |

Data problems are reported as warnings with ids only (hidden wishes on joined lists, lists or gifts of people who left a group, gifts with an unknown recipient).

### Running it

All from GitHub → **Actions → Admin tasks → Run workflow** (works on a phone):

1. `set-superadmin` with your e-mail (log in to v3 once first; log out and in again afterwards).
2. `migrate-dry-run`: reads v2 and shows counts + warnings (ids only) in the run summary. Migrates nothing; it only writes the private report `admin/migration-report` with names, shown in the app under **Beheer → Migratie** (superadmin only, because the repository and its Actions logs are public).
3. `migrate-write`: writes all documents that don't exist yet. Re-running is safe: existing documents are skipped (`--overwrite` only via the script).
4. In the app: **Beheer: v2-leden koppelen** — link each v2 person to an account. One person in several groups is linked everywhere at once. Linking can be undone.

Secrets: `FIREBASE_ADMIN_SERVICE_ACCOUNT` (project esint-4cc67, roles _Firebase Authentication Admin_ + _Cloud Datastore User_) and `V2_SERVICE_ACCOUNT` (project esint-v2, role _Firebase Realtime Database Viewer_). Locally the same scripts run against the emulators (`--from-json <export.json>`).

### Groups and invites (implemented)

```
invites/{id}   groupId, groupName, memberId (null = anyone), memberName, createdBy, createdByName,
               createdAt, expiresAt (max 31 days), revoked
```

- **New group** (`/groups/new`): one batch creates the group, the creator as `admin` member and their own household. Rules check the creator is the only account and is admin.
- **Invite link** (admins, `/groups/{gid}/manage`): `memberId == null`. Whoever opens `/invite/{id}` (login first; the redirect is kept) joins as a new `member` with their own household, in one batch. The member document stores `inviteId`; rules check the invite is for this group, not revoked or expired, and that the joiner only adds themselves to `accounts`.
- **Personal claim link** (admins, per member without account): `memberId` set. Opening it lets you _become_ that member (`uid`, `inviteId`, `claimed: true`). Single use, because rules require the member's `uid` to still be null.
- Admins can revoke links and edit the group name and description.

### Households (implemented, Cloud Functions)

As in v2, no admin is needed: you invite someone to **your** wishlist.

| Function (`functions/src/households.ts`, region `europe-west1`) | What it does                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createHouseholdInvite({ groupId })`                            | Creates `invites/{id}` with `type: 'household'`, `householdId`, `listName` (30 days). Caller must be a group member.                                                                                                                                                                                                                                                                                      |
| `joinHousehold({ inviteId, profile })`                          | Caller joins that household (and the group, if not a member yet). If the caller's old household becomes empty: its wishes and their history move to the new list, its gifts move along (buyer and recipient side) and the old household is deleted. Gifts **between** the two households (either direction) would become gifts to yourself, so they are deleted together with their claims (no spoilers). |
| `leaveHousehold({ groupId, memberId?, listName })`              | Leave your shared household, or remove someone from your own household. The list stays with whoever remains; the leaver gets a new, empty household. Not allowed for the last member.                                                                                                                                                                                                                     |

All changes run in one Firestore transaction with the Admin SDK. Known limitation: if someone leaves a couple to join another household while their partner stays, gifts the new household had bought for the old couple stay visible to them.

Tests: `npm run test:functions` (auth, Firestore and Functions emulators), also in CI. Live deploys include `functions`. That needs the Blaze plan and the deploy service account roles _Cloud Functions Admin_ and _Artifact Registry Administrator_.

### Wishes: editing, history and link previews (implemented)

- Members of a household add, edit and delete wishes on their own (shared) list (`name`, `url`, `urlTitle`, `createdBy`, timestamps). The rules allow nothing else, in particular not `preview`, `historyCount` or `history`.
- Cloud Function `wishWritten` (Firestore trigger on `groups/{gid}/households/{hid}/wishes/{wid}`):
  - **History:** when name, link or link title changes, the previous version goes to `history/` and `historyCount` is incremented. The app shows "Eerdere versies" from that field; it only uses count queries for migrated v2 wishes without it.
  - **Link preview:** when a link is added or changed, the function fetches the page and stores `preview: { title, image, siteName, fetchedAt }` from Open Graph / Twitter tags, `<title>` or the first `<img>`. An empty result is stored too, so it isn't retried. SSRF protection: http(s) only, hosts resolving to private, loopback, link-local or metadata addresses are refused, at most 3 checked redirects, 6 s timeout, 512 KB max.
- Admin task `backfill-previews` fills previews for existing wishes (e.g. migrated ones).

### Taking gifts and the current event (implemented)

- **A group is one edition** (as in v2: next year the family creates a new group), so a group has exactly one event, no archive. `groups/{gid}.currentEventId` points at it. The migration writes it for v2 groups (`sint`, "Sinterklaas", date unknown); for new groups Cloud Function `ensureCurrentEvent` creates it on first use (`sint`, "Sinterklaas {year}", 5 December 19:00 Brussels time). It never moves on to a next year.
- Admin task `reset-data` (with a dry run) deletes `groups`, `invites` and `admin` but keeps `users` and login accounts, so the migration can be run again from scratch; accounts then have to be linked again.
- **Date of pakjesavond:** `events/{eid}.celebrationAt` (timestamp or null). Admins of the group set or clear it under _Groep beheren → Pakjesavond_ (rules: admin only, only that field). The start page counts down to the date of the **active group** (the group opened last, `users/{uid}.activeGroupId`); without a date it says so (admins get a link to set it). On the evening itself (12 hours from the start) it shows "Het is pakjesavond!", afterwards "Pakjesavond was op …". The group page shows the date under the name.
- **Take** ("Ik koop dit"): one batch creates `claims/{wishId}` (visible to everyone except the recipient household) and `gifts/{wishId}` (visible only to the buying household). The rules require both together; the claim id = wish id, so a wish can be taken once. **Untake** deletes both together.
- **Gifts added by hand**: `gifts/{auto id}` with `manual: true`; name and recipient can be edited.
- Function `wishWritten` also keeps gifts in sync: a renamed wish renames the gift. A deleted wish that someone took keeps the gift with `deletedByOwner: true` (the buyer sees "… heeft deze wens verwijderd") and removes the claim.

### Lists and leaving a group (implemented)

- Members of a household rename their list (pencil next to the title; rules: only `listName`, 1–100 characters). New lists get "Verlanglijst van {name}" in the creator's language.
- **Leave group** (door icon per group on the Groepen page, with a confirmation; callable `leaveGroup`): on a shared list you just step off it. Alone on your list: list, wishes and history are deleted, the gifts your household bought are removed (their wishes become free again), gifts others bought for you stay with them as "wish deleted". The last admin leaving makes another member admin; the last member leaving deletes the group and its invite links.

### "For whom" on wishes and gifts (implemented)

- Optional free text `forWhom` (max. 60) on wishes and manual gifts: for a child without an account, or one of a couple. Shown as a small label with a person icon. Taking a wish copies it to the gift; the `wishWritten` function keeps it in sync and counts a change as an edit (history, buyer notification).

### Poems (implemented, first version)

- `events/{eid}/poems/{pid}`: `authorHouseholdId, recipientHouseholdId, forWhom, title, text, status (draft|ready), revealAuthor, createdAt, updatedAt, updatedBy`. Rules: read/write only by members of the writing household; not for your own household.
- A poem goes with a **gift** (`giftId`): one of the writing household's gifts in Onze cadeaus; the recipient follows from the gift (rules check buyer and recipient). Poems from before have `giftId: null`: they keep working, and the editor asks to pick the gift. Published poems show the gift's name.
- Editor (`/groups/{gid}/poems/{pid}`, `new` to start): autosave 1.2 s after typing, both partners edit the same poem (last write wins; remote changes are applied while you're not typing), "laatst aangepast door …".
- **Reading mode** (`PoemReader`): full screen, one stanza at a time (stanzas = blocks separated by empty lines), next/previous, keeps the screen on (Wake Lock).
- **Archive** (replaces the earlier "Gedichten delen"): `groups/{gid}/archivePoems/{id}` (no year: the group is the year) with forWhom, from (who wrote it; empty = unknown), title, text, giftName, language, addedBy. Everyone in the group reads it. After the evening an admin presses _Groep beheren → Gedichtenarchief → Gedichten naar het archief_. The callable `archivePoems` (`functions/src/archive.ts`) then copies every poem with text, household and secret poems (there is no "ready" step: all poems are finished by pakjesavond), to `ev-{eid}-{pid}` / `ev-{eid}-secret-{pid}` with `sourceEventId`. "For whom" is the poem's "wie precies" or else the recipient household. "From" is always the writing household, or the writer's own name for a secret poem. While writing, every poem is signed "Sint" (no choice any more); in the archive the writers are always shown. Pressing it again updates the copies and removes poems that were emptied or deleted; `undo` removes this year's copies. The event gets `archivedAt` (function only). Poems of earlier years are typed in by admins and the members they choose (`groups/{gid}.archivists`: member ids, set by admins); the rules check this, and copies with `sourceEventId` can't be changed from the app. Linking old poems: the archivist picks the group (one group per year), the person (a member: `memberId` and `recipientHouseholdId`, or a name typed in) and optionally the gift (`giftId` and `giftName`, or a gift typed as text). Once a group's pakjesavond date has passed, admins and archivists may read all of its gifts (rule `canArchive(gid) && eventPassed()`); before that, gifts stay private to the buying household. Migrated groups need their date set first (Groep beheren). Callable `transcribePoem` (any group member: the archive form and the camera button in the poem editor, for a poem first written on paper): a photo (resized in the browser to at most 2000 px, JPEG) is read by Claude Haiku into title and text, and the writer corrects it. In the archive form the button also takes a PDF (max. 6 MB; Haiku reads PDFs as documents). The scan (the resized JPEG or the PDF) is stored in Firebase Storage at `groups/{gid}/archive/{poemId}/original.jpg|pdf`, linked from the poem (`original: { path, contentType }`), and opened with _Origineel bekijken_ in the archive. `storage.rules`: group members read, admins and archivists upload (JPEG or PDF, under 10 MB) and delete; the group is looked up in Firestore. Deploy: a separate CI step for the Storage rules. `firebase.json` names the bucket through the deploy target `archive` (`.firebaserc`: `esint-4cc67.firebasestorage.app`), because looking up the project's default bucket fails for this project. The deploy service account needs the role "Cloud Storage for Firebase Admin". Both forms use one component, `src/lib/PoemWriter.svelte`: the text, the scan button, full-screen writing and the rhyme helper. The scan code lives in `src/lib/scans.ts`. In this year's poems the scan is stored too, next to the poem and just as private: `groups/{gid}/events/{eid}/poems/{pid}/…` (the writing household) or `…/secretPoems/{pid}/…` (only the writer). It is uploaded once the poem exists and linked as `original`. `archivePoems` copies it to the archive folder (`ScanBucket`; the bucket is `{project}.firebasestorage.app`), removes copies that leave the archive, and archives a poem without its scan if the copy fails. It is limited to 100 photos per group per day (`hintUsage/photos-{date}`) and counted in `aiUsage` (`photo`). Note: `npm run reset-data` / the migration also delete the archive (everything except users).
- Later: photo of the surprise, archive across years/groups, rhyme helper.

### Rhyme helper (implemented)

- In the poem editor (light bulb): **Rijmwoorden** for a word (default: the last word before the cursor), **Een duwtje** (2–3 ideas in full sentences, never a poem line), **Voorbeeldzinnen** (2–3 complete example lines to rewrite in your own words, one line each, never a stanza). `postProcess` enforces the limits.
- **Context and language:** each hint gets the whole poem so far (max. 4000 characters), the stanza at the cursor, the gift name and who it is for. Poems have a `language` (nl/en/de/fr, or null = _Automatisch_): the app recognises it from common words while you type (`src/lib/language.ts`, instant and free) and the prompt tells the model to write every hint in that language. **Voorbeeldzinnen** are rhyming couplets (two lines).
- **Full-screen writing** (phone): the maximize icon next to the poem text opens the text full screen; the hints become a toolbar right above the keyboard (follows `visualViewport`), "Rijm op …" uses the word before the cursor, and the buttons don't take the focus, so the keyboard stays open.
- Callable `poemHint` (functions/src/hints.ts) → Claude Haiku 5.5 (`claude-haiku-5-5`, structured output `{ suggestions: string[] }`, thinking off). Sends the poem, the stanza at the cursor, the gift, "for whom" and the language. Kinds: rhyme words, a nudge, example couplets, and **smooth** ("Vloeiender maken"): on request the writers' poem is reworked to read fluently. Every line must keep its own last word, so the rhymes stay; `smoothPoem` checks this line by line and keeps the original line wherever the last word changed. The app shows it as a proposal, with the changed lines marked, plus _Overnemen_ and _Ongedaan maken_. It counts as one hint. Limit: 30 hints per household per day (rhyme words are free and don't count; safety cap 200 per day) (`groups/{gid}/hintUsage/{hid}-{date}`, functions only). Rhyme words come from our own rhyme lists, `functions/data/rhymes/{nl,de,fr,en}.json` (about 2 MB together, loaded once per function instance). The lists are built by `npm run build:rhymes` (`scripts/rhymes/build.ts`) from pronunciation dictionaries (open-dict-data/ipa-dict: Wiktionary and CMU data) and word frequencies (hermitdave/FrequencyWords, OpenSubtitles 2018). The 50,000 most frequent words per language are kept, grouped by rhyme sound: the stressed vowel and everything after it in the pronunciation (`scripts/rhymes/ipa.ts`; French: the last vowel). Looking up a word (`functions/src/rhymeDict.ts`) gives all words with the same sound, except the word itself and longer forms of it (graben → not begraben). Unknown words such as compounds use their longest known end (pakjesavond → avond → vond). In big groups, words that share more of the spelling come first (cadeau → rideau, bateau). With 12 or fewer rhymes they are shown directly; with more, Haiku picks the 12 most usable, but only from the list. Words that are not in the lists at all (names such as "Lucio") fall back to Haiku suggesting rhymes from the word alone. These are checked by pronunciation when the word is in the lists, and in Dutch and German by spelling otherwise (`functions/src/rhyme.ts`); if too few are left, Haiku is asked once more.
- Usage per account in `aiUsage/{uid}` (`count`, per kind, `inputTokens`, `outputTokens`, `firstAt`, `lastAt`), written by the function, readable by the superadmin only; shown under _Beheer → AI-gebruik_ with an estimated cost (Haiku 5.5 prices). No poem content is stored.
- API key: GitHub secret `ANTHROPIC_API_KEY` → _Admin tasks → set-anthropic-key_ stores it in Secret Manager (`ANTHROPIC_API_KEY`, bound to the function via `defineSecret`). The deploy service account needs _Secret Manager Admin_; the Secret Manager API must be enabled.

### Navigation (implemented)

- Bottom bar: Start · Groepen · Lijstjes · Cadeaus · Gedichten · Archief; the last three open the **active group** (`users/{uid}.activeGroupId`, changed only with the star "Maak actief"; default: the first group). Every page uses one header (`PageHeader`): a small line above the title (the group name, or "eSint" / "Beheer" on pages without a group), the title, icon actions on the right, and on deeper pages (a wish list, a poem, Alle gedichten, Groep beheren, Nieuwe groep, the admin pages) a back arrow on the left. Groep beheren is split into blocks with icons: pakjesavond date, poem sharing, invites and personal links, active links, group name.
- Gedichten shows only your own poems (household and secret). The **Archief** tab (`/archive`) shows one group at a time. The group is chosen in a dropdown at the top: remembered on the device, the active group by default, newest pakjesavond first. There is one card per **household**, with the people ("wie precies") as subtitles. Each person's gifts (once revealed) come with the poem that goes with them. Poems without a revealed gift are shown too: a gift typed in by hand is shown like a gift. They're placed by their recipient household, else the chosen member's household, else by matching the name; poems that can't be placed go under _Anderen_. Each gift or poem is one row: a feather badge (tap to read) or a gift badge (no poem), the gift name (or the poem title), and one muted line with the giver, the poem's writer when it differs from the giver, and the poem title. A card's header counts its gifts and poems; entries for the whole household get the label _Voor het hele huishouden_ when the card also has people. Names that are e-mail addresses (accounts without a name) are shown as the part before the @. _Origineel bekijken_ and editing sit in the reading view (`PoemReader`'s `tools` snippet). There's also a search, and admins and archivists add (`/archive/{gid}/new`) and edit poems typed in by hand.

### Secret gifts within a household (implemented)

- A gift from one partner to the other (or to a child) must stay hidden from the rest of the household, while normal gifts are shared by the household. So secret gifts live apart: `events/{eid}/secretGifts/{id} { ownerUid, householdId, name, forWhom, createdBy, createdAt }` and their poems in `events/{eid}/secretPoems/{id}` (poem fields + `ownerUid`). Rules: only the owner's account can read or write them; a secret poem's gift must be one of the owner's secret gifts.
- Onze cadeaus: the "Voor" list has _Geheim, voor iemand bij ons thuis_ (each housemate, or someone else with "Wie precies" filled in); a separate section _Geheim – alleen jij ziet dit_; the feather opens a secret poem (`?secret=1`).
- Archiving also includes ready secret poems, signed "Sint" or, when revealed, with the writer's own name. Leaving a group deletes your secret gifts and poems.

### Notifications (implemented)

- Web Push via Firebase Cloud Messaging, per device: _Profiel → Meldingen op dit toestel_. Turning it on asks the browser for permission, subscribes through the app's own service worker (VAPID key `PUBLIC_FIREBASE_VAPID_KEY`, public) and stores `users/{uid}/devices/{sha256(token)} { token, updatedAt }` (rules: only the user). The token is refreshed on app start; signing out removes the device.
- Function `wishWritten`: for a **new wish** (created less than 5 minutes ago, so migrated or merged wishes don't count) it sends a data message to every device of every group member outside the list's household, in the recipient's language ("Nieuwe wens op {lijst}", body = wish name, tag per list so new wishes replace the previous notification). Dead tokens are deleted. The service worker shows the notification and opens the list on tap.
- A wish someone took that is **changed or deleted** notifies the buying household ("Wens aangepast op …" / "Wens verwijderd van …", "(jullie kopen dit)").
- In the emulator nothing is sent (only logged).

### Privacy

- The superadmin can read groups and members (to link them) but **not** wishes, gifts or claims.
- Claims ("taken") are never readable by the household the wish belongs to — also not by the partner.
- Gifts are readable only by the buying household (both partners).
- Workflow output contains counts and ids only, no names or wishes.

### Domain

The app runs on **https://e-sint.haesena.io** (Firebase Hosting custom domain; add it under Authentication → Authorized domains). A small script at the top of `src/app.html` sends visitors of the old addresses `esint-4cc67.web.app` and `esint-4cc67.firebaseapp.com` to the same page on the new domain. Preview channels (`esint-4cc67--…web.app`) and Firebase's own pages under `/__/` (sign-in handler, password reset) are not redirected. Hosting allows only a few preview channels, so the preview job first deletes the channels of closed PRs (`pr{N}-…`, step "Remove previews of closed PRs"). Installed apps and push notifications belong to one address: after the move, install the app again and turn notifications on again in the profile.

### Printing poems

A printer icon in the poem editor and in the read-aloud mode (so also in the archive) prints the poem: "Voor …", the title, the poem with its stanzas, and the signature ("Sint"; in the archive "Sint (door …)"). `printPoem()` (`src/lib/print.svelte.ts`) puts the poem in `<PrintSheet>` (rendered by the layout) and calls `window.print()`. Print styles hide the rest of the app (`:has()`), and the poem is printed as a centred serif block on A4 with 2 cm margins.

**Word export:** the download icon on the Gedichten page saves every poem with text as a Word file: the household's poems and your own secret poems, sorted by recipient, one per page (A4, Georgia, laid out like the printout). `src/lib/exportWord.ts` builds it in the browser with the `docx` library, which is only loaded when you export.

### Revealing the gifts (after the evening)

In _Groep beheren → Gedichtenarchief_, an admin switches on **"Cadeaus bekendmaken"**. This sets `events/{eid}.giftsRevealed` (admins only; it can be switched off again). With the switch on, the rules let every group member read that event's `gifts` and `secretGifts`, but not change them; without it, gifts stay private to the buyer. Each group has its own switch, so earlier years can be revealed too. When the switch goes on, the Firestore trigger `eventUpdated` sends a push notification to every group member with notifications enabled ("De cadeaus van … zijn bekend", opens `/archive`). It is sent once per event: `revealNotifiedAt` is set, and switching off and on again doesn't send it again.

Where it shows:

- **Archief:** each group gets a _Cadeaus_ part: per recipient ("wie precies", else the household) the gifts and the giver. The giver is the buying household, or for a secret gift the person who added it (`createdBy` → member). Once the gifts are revealed, a poem that goes with a gift (`archivePoems.giftId`, now also set for secret poems) is shown in its gift card (title, writer, tap to read) instead of in the poem list. The list keeps only poems without a revealed gift. The search also searches gifts.
- **Wish lists:** a wish that was given shows _"Gekregen van …"_. Below the list, _Gekregen_ shows everything the household got, including gifts that weren't on the list and secret gifts.
