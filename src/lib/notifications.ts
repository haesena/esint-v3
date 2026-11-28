/**
 * Push notifications (Firebase Cloud Messaging, Web Push). Per device: turning them on asks the
 * browser for permission, subscribes through our service worker and stores the token under
 * users/{uid}/devices/{id}. The Cloud Function `wishWritten` sends to those tokens.
 */
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { PUBLIC_FIREBASE_VAPID_KEY } from '$app/env/public';
import { app, db } from './firebase';

const DEVICE_KEY = 'esint-push-device';

/** The Web Push key is set (otherwise the app doesn't offer notifications at all). */
export const notificationsConfigured = Boolean(PUBLIC_FIREBASE_VAPID_KEY);

/** Notifications can be offered: configured, and this browser supports Web Push. */
export async function notificationsSupported(): Promise<boolean> {
	if (!PUBLIC_FIREBASE_VAPID_KEY) return false;
	if (typeof window === 'undefined') return false;
	if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window))
		return false;
	const { isSupported } = await import('firebase/messaging');
	return isSupported();
}

export const permissionDenied = () =>
	typeof Notification !== 'undefined' && Notification.permission === 'denied';

function storedDeviceId(): string | null {
	try {
		return localStorage.getItem(DEVICE_KEY);
	} catch {
		return null;
	}
}

function storeDeviceId(id: string | null) {
	try {
		if (id) localStorage.setItem(DEVICE_KEY, id);
		else localStorage.removeItem(DEVICE_KEY);
	} catch {
		// private mode: the toggle just won't remember this device
	}
}

/** Document id for a token: tokens are long and contain characters ids shouldn't have. */
export async function deviceIdFor(token: string): Promise<string> {
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
	return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join(
		''
	);
}

const deviceDoc = (uid: string, id: string) => doc(db, 'users', uid, 'devices', id);

/** Are notifications on for this device (permission granted and token stored)? */
export async function notificationsEnabled(uid: string): Promise<boolean> {
	const id = storedDeviceId();
	if (!id || Notification.permission !== 'granted') return false;
	return (await getDoc(deviceDoc(uid, id))).exists();
}

async function currentToken(): Promise<string> {
	const { getMessaging, getToken } = await import('firebase/messaging');
	return getToken(getMessaging(app), {
		vapidKey: PUBLIC_FIREBASE_VAPID_KEY,
		serviceWorkerRegistration: await navigator.serviceWorker.ready
	});
}

/** Ask permission and register this device. Returns false when the user refused. */
export async function enableNotifications(uid: string): Promise<boolean> {
	if ((await Notification.requestPermission()) !== 'granted') return false;
	const token = await currentToken();
	const id = await deviceIdFor(token);
	await setDoc(deviceDoc(uid, id), { token, updatedAt: serverTimestamp() });
	storeDeviceId(id);
	return true;
}

/** Keep the stored token fresh (tokens can change); call when the app starts. */
export async function refreshNotificationToken(uid: string): Promise<void> {
	const id = storedDeviceId();
	if (!id || Notification.permission !== 'granted') return;
	const token = await currentToken();
	const newId = await deviceIdFor(token);
	if (newId !== id) {
		await deleteDoc(deviceDoc(uid, id)).catch(() => undefined);
		storeDeviceId(newId);
	}
	await setDoc(deviceDoc(uid, newId), { token, updatedAt: serverTimestamp() });
}

/** Unregister this device. */
export async function disableNotifications(uid: string): Promise<void> {
	const id = storedDeviceId();
	if (id) await deleteDoc(deviceDoc(uid, id));
	storeDeviceId(null);
	try {
		const { deleteToken, getMessaging } = await import('firebase/messaging');
		await deleteToken(getMessaging(app));
	} catch (e) {
		console.warn('Could not delete push token', e);
	}
}
