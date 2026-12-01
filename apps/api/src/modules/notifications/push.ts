import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';

export interface PushMessage {
  token: string;
  title: string;
  body: string;
  /** Opened when the donor taps the notification. */
  link: string;
  data: Record<string, string>;
}

export type SendPush = (message: PushMessage) => Promise<void>;

/** The token is dead (app uninstalled, permission revoked). Don't retry; forget the token. */
export class InvalidPushTokenError extends Error {
  constructor(public readonly code: string) {
    super(`Invalid FCM token (${code})`);
    this.name = 'InvalidPushTokenError';
  }
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/**
 * FCM web push via Firebase Admin, configured from env. Returns null when Firebase isn't
 * configured, and callers simply skip the push channel.
 */
export function createPushSender(): SendPush | null {
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail } = env;
  const privateKey = env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    logger.warn('Firebase not configured: push notifications disabled');
    return null;
  }

  const app = getApps()[0] ?? initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  const messaging = getMessaging(app);

  return async (message) => {
    try {
      await messaging.send({
        token: message.token,
        notification: { title: message.title, body: message.body },
        data: message.data,
        webpush: {
          // FCM rejects non-HTTPS links (e.g. http://localhost in dev). The web service worker
          // builds the click URL from data.requestId anyway, so the link is only a fallback.
          ...(message.link.startsWith('https://') && { fcmOptions: { link: message.link } }),
          headers: { Urgency: 'high' },
        },
      });
    } catch (err) {
      const code = (err as { code?: unknown }).code;
      if (typeof code === 'string' && INVALID_TOKEN_CODES.has(code)) throw new InvalidPushTokenError(code);
      throw err;
    }
  };
}
