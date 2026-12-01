import { api } from "./api";

/*
 * FCM web push for donors.
 *
 * The Firebase SDK is only used here, in the page, to turn a Push API subscription into an FCM
 * registration token (getToken). The token goes to PUT /donors/me/fcm-token; the worker sends
 * to it. Display and click handling live in public/push-sw.js, which has no Firebase code.
 * The SDK is imported lazily so it never weighs on the first load.
 */

// NEXT_PUBLIC_* are inlined at build time, so each must be referenced literally.
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
const VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
const SW_URL = "/push-sw.js";

/**
 * unconfigured: no Firebase env vars (push is optional; email + in-app still work)
 * unsupported:  browser has no Push API (e.g. iOS Safari outside an installed home-screen app)
 * default / granted / denied: Notification.permission
 */
export type PushState = "unconfigured" | "unsupported" | NotificationPermission;

const isConfigured = () => Object.values(firebaseConfig).every(Boolean) && Boolean(VAPID_KEY);

async function messagingIfSupported() {
  const [{ getApps, initializeApp }, messaging] = await Promise.all([
    import("firebase/app"),
    import("firebase/messaging"),
  ]);
  if (!(await messaging.isSupported())) return null;
  const app = getApps()[0] ?? initializeApp(firebaseConfig);
  return { messaging, instance: messaging.getMessaging(app) };
}

export async function getPushState(): Promise<PushState> {
  if (!isConfigured()) return "unconfigured";
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) {
    return "unsupported";
  }
  if (!(await messagingIfSupported())) return "unsupported";
  return Notification.permission;
}

/** Registers the worker and returns this browser's FCM token. Permission must already be granted. */
async function currentToken(): Promise<string | null> {
  const m = await messagingIfSupported();
  if (!m) return null;
  const registration = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  await navigator.serviceWorker.ready;
  return m.messaging.getToken(m.instance, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
}

/**
 * Asks for permission and checks this device can get a token, without saving it: during first
 * onboarding the donor profile doesn't exist yet (syncPushToken saves it afterwards). Call from a click
 * handler; browsers (Safari especially) ignore permission prompts that aren't user-initiated.
 */
export async function requestPushToken(): Promise<{ state: PushState; token: string | null }> {
  const state = await getPushState();
  if (state === "unconfigured" || state === "unsupported" || state === "denied") return { state, token: null };
  const permission = state === "granted" ? state : await Notification.requestPermission();
  if (permission !== "granted") return { state: permission, token: null };
  return { state: "granted", token: await currentToken() };
}

const SYNCED_KEY = "pulse:fcm-token-synced";

/**
 * FCM tokens rotate, and the server forgets dead ones. If permission is already granted, re-send
 * the current token once per tab session. Silent: push is best-effort, so failures are ignored.
 */
export async function syncPushToken(): Promise<void> {
  try {
    if ((await getPushState()) !== "granted") return;
    const token = await currentToken();
    if (!token || sessionStorage.getItem(SYNCED_KEY) === token) return;
    await api.donor.setFcmToken(token);
    sessionStorage.setItem(SYNCED_KEY, token);
  } catch {
    // Not onboarded yet (404), offline, or FCM unavailable: try again next session.
  }
}

/** On logout: stop this device getting the previous donor's alerts. Best-effort. */
export async function forgetPushToken(): Promise<void> {
  sessionStorage.removeItem(SYNCED_KEY);
  await api.donor.setFcmToken(null).catch(() => undefined);
}
