/**
 * Push notifications, on every device a user turned them on for (users/{uid}/devices):
 * - a new wish: to everyone in the group except the household whose list it is;
 * - a taken wish changed or deleted: to the household buying it;
 * - the gifts revealed after the evening: to everyone in the group.
 */
import type { DocumentReference, Firestore, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';

export type Lang = 'nl' | 'en' | 'de' | 'fr';

const TEXT: Record<Lang, (list: string) => string> = {
	nl: (list) => `Nieuwe wens op ${list}`,
	en: (list) => `New wish on ${list}`,
	de: (list) => `Neuer Wunsch auf ${list}`,
	fr: (list) => `Nouveau souhait sur ${list}`
};

const isLang = (v: unknown): v is Lang => v === 'nl' || v === 'en' || v === 'de' || v === 'fr';

export interface PushMessage {
	token: string;
	data: { title: string; body: string; url: string; tag: string };
}

export interface SendResult {
	/** Per message: undefined = sent, otherwise the FCM error code. */
	errors: (string | undefined)[];
}

export type Sender = (messages: PushMessage[]) => Promise<SendResult>;

/** Error codes meaning the token is gone for good: remove the device. */
const DEAD_TOKEN = new Set([
	'messaging/registration-token-not-registered',
	'messaging/invalid-registration-token',
	'messaging/invalid-argument'
]);

/**
 * Only for wishes added just now by someone. Wishes created by the migration or moved by a
 * household merge keep their old createdAt and are skipped.
 */
export function isFreshWish(createdAt: unknown, now: Date): boolean {
	const ts = createdAt as Timestamp | null | undefined;
	if (!ts || typeof ts.toMillis !== 'function') return false;
	return Math.abs(now.getTime() - ts.toMillis()) < 5 * 60_000;
}

export async function notifyNewWish(
	db: Firestore,
	send: Sender,
	path: { gid: string; hid: string; wid: string },
	wish: { name?: unknown; createdAt?: unknown },
	now = new Date()
): Promise<{ sent: number; removed: number }> {
	if (!isFreshWish(wish.createdAt, now)) return { sent: 0, removed: 0 };
	const groupRef = db.doc(`groups/${path.gid}`);
	const [household, members] = await Promise.all([
		groupRef.collection('households').doc(path.hid).get(),
		groupRef.collection('members').get()
	]);
	const listName = String(household.data()?.listName ?? household.data()?.name ?? '');
	const uids = [
		...new Set(
			members.docs
				.map((m) => m.data())
				.filter((m) => typeof m.uid === 'string' && m.uid && m.householdId !== path.hid)
				.map((m) => m.uid as string)
		)
	];

	return sendToUsers(db, send, uids, (lang) => ({
		title: TEXT[lang](listName),
		body: (typeof wish.name === 'string' ? wish.name : '').slice(0, 200),
		url: `/groups/${path.gid}/households/${path.hid}`,
		// One notification per list: new wishes replace the previous one.
		tag: `wish-${path.gid}-${path.hid}`
	}));
}

/** Send one message (built per language) to every device of these users; drop dead tokens. */
async function sendToUsers(
	db: Firestore,
	send: Sender,
	uids: string[],
	build: (lang: Lang) => PushMessage['data']
): Promise<{ sent: number; removed: number }> {
	const messages: PushMessage[] = [];
	const refs: DocumentReference[] = [];
	for (const uid of uids) {
		const [profile, devices] = await Promise.all([
			db.doc(`users/${uid}`).get(),
			db.collection(`users/${uid}/devices`).get()
		]);
		const language: unknown = profile.data()?.language;
		const lang: Lang = isLang(language) ? language : 'nl';
		for (const device of devices.docs) {
			const token: unknown = device.data().token;
			if (typeof token !== 'string' || !token) continue;
			messages.push({ token, data: build(lang) });
			refs.push(device.ref);
		}
	}
	if (messages.length === 0) return { sent: 0, removed: 0 };

	const { errors } = await send(messages);
	const dead = refs.filter((_, i) => {
		const code = errors[i];
		return code !== undefined && DEAD_TOKEN.has(code);
	});
	await Promise.all(dead.map((r) => r.delete()));
	const sent = errors.filter((e) => !e).length;
	logger.info('Notification', { recipients: uids.length, sent, removed: dead.length });
	return { sent, removed: dead.length };
}

const CHANGED: Record<Lang, (list: string) => string> = {
	nl: (list) => `Wens aangepast op ${list}`,
	en: (list) => `Wish changed on ${list}`,
	de: (list) => `Wunsch geändert auf ${list}`,
	fr: (list) => `Souhait modifié sur ${list}`
};
const DELETED: Record<Lang, (list: string) => string> = {
	nl: (list) => `Wens verwijderd van ${list}`,
	en: (list) => `Wish removed from ${list}`,
	de: (list) => `Wunsch entfernt von ${list}`,
	fr: (list) => `Souhait supprimé de ${list}`
};
const YOU_BUY: Record<Lang, string> = {
	nl: 'jullie kopen dit',
	en: 'you’re buying this',
	de: 'ihr kauft das',
	fr: 'vous l’achetez'
};

/**
 * A wish someone already took was changed or deleted: tell the buying household (they may
 * already have bought it). Gift id = wish id, in any event of the group.
 */
export async function notifyBuyers(
	db: Firestore,
	send: Sender,
	path: { gid: string; hid: string; wid: string },
	kind: 'changed' | 'deleted',
	wishName: string
): Promise<{ sent: number; removed: number }> {
	const groupRef = db.doc(`groups/${path.gid}`);
	const events = await groupRef.collection('events').get();
	const buyers = new Set<string>();
	for (const e of events.docs) {
		const gift = await e.ref.collection('gifts').doc(path.wid).get();
		const g = gift.data();
		if (g?.recipientHouseholdId === path.hid && typeof g.buyerHouseholdId === 'string') {
			buyers.add(g.buyerHouseholdId);
		}
	}
	if (buyers.size === 0) return { sent: 0, removed: 0 };

	const [household, members] = await Promise.all([
		groupRef.collection('households').doc(path.hid).get(),
		groupRef.collection('members').get()
	]);
	const listName = String(household.data()?.listName ?? household.data()?.name ?? '');
	const uids = [
		...new Set(
			members.docs
				.map((m) => m.data())
				.filter((m) => typeof m.uid === 'string' && m.uid && buyers.has(String(m.householdId)))
				.map((m) => m.uid as string)
		)
	];
	return sendToUsers(db, send, uids, (lang) => ({
		title: (kind === 'changed' ? CHANGED : DELETED)[lang](listName),
		body: `${wishName.slice(0, 200)} (${YOU_BUY[lang]})`,
		url:
			kind === 'changed'
				? `/groups/${path.gid}/households/${path.hid}`
				: `/groups/${path.gid}/gifts`,
		tag: `gift-${path.gid}-${path.wid}`
	}));
}

const REVEALED_TITLE: Record<Lang, (group: string) => string> = {
	nl: (group) => `De cadeaus van ${group} zijn bekend`,
	en: (group) => `The gifts of ${group} are revealed`,
	de: (group) => `Die Geschenke von ${group} sind bekannt`,
	fr: (group) => `Les cadeaux de ${group} sont révélés`
};
const REVEALED_BODY: Record<Lang, string> = {
	nl: 'Kijk in het archief wie wat gaf.',
	en: 'See in the archive who gave what.',
	de: 'Schau im Archiv, wer was geschenkt hat.',
	fr: 'Regarde dans les archives qui a offert quoi.'
};

/**
 * An admin revealed the gifts after the evening: tell everyone in the group (once per event:
 * switching it off and on again doesn't send it again).
 */
export async function notifyGiftsRevealed(
	db: Firestore,
	send: Sender,
	path: { gid: string; eid: string },
	before: { giftsRevealed?: unknown } | undefined,
	after: { giftsRevealed?: unknown; revealNotifiedAt?: unknown } | undefined,
	now = new Date()
): Promise<{ sent: number; removed: number }> {
	if (after?.giftsRevealed !== true || before?.giftsRevealed === true)
		return { sent: 0, removed: 0 };
	if (after.revealNotifiedAt) return { sent: 0, removed: 0 };
	const groupRef = db.doc(`groups/${path.gid}`);
	await groupRef.collection('events').doc(path.eid).update({ revealNotifiedAt: now });
	const [group, members] = await Promise.all([
		groupRef.get(),
		groupRef.collection('members').get()
	]);
	const groupName = String(group.data()?.name ?? '');
	const uids = [
		...new Set(
			members.docs
				.map((m) => m.data().uid as unknown)
				.filter((uid): uid is string => typeof uid === 'string' && uid !== '')
		)
	];
	return sendToUsers(db, send, uids, (lang) => ({
		title: REVEALED_TITLE[lang](groupName),
		body: REVEALED_BODY[lang],
		url: '/archive',
		tag: `reveal-${path.gid}-${path.eid}`
	}));
}
