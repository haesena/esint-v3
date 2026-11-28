/**
 * Push notification when someone adds a wish: to everyone in the group except the household whose
 * list it is, on every device they turned notifications on for (users/{uid}/devices).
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
			messages.push({
				token,
				data: {
					title: TEXT[lang](listName),
					body: (typeof wish.name === 'string' ? wish.name : '').slice(0, 200),
					url: `/groups/${path.gid}/households/${path.hid}`,
					// One notification per list: new wishes replace the previous one.
					tag: `wish-${path.gid}-${path.hid}`
				}
			});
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
	logger.info('Wish notification', { recipients: uids.length, sent, removed: dead.length });
	return { sent, removed: dead.length };
}
