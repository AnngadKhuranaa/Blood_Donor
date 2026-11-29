import type { Redis } from 'ioredis';
import { z } from 'zod';
import { logger } from '../lib/logger.js';
import { FORWARDED_EVENTS, requestEvents } from '../modules/requests/requestEvents.js';

/*
 * The worker changes requests too (new alerts, radius expansion, escalation, expiry), but the
 * sockets live in the API process. The worker publishes those domain events to a Redis channel;
 * every API instance subscribes and re-emits them locally, where realtime/socket.ts picks them up.
 * Uses the ioredis we already have instead of adding the Socket.io Redis adapter + emitter.
 */

export const EVENTS_CHANNEL = 'pulse:events';

const RESPONSE_STATUSES = [
  'NOTIFIED',
  'ACCEPTED',
  'DECLINED',
  'ARRIVED',
  'DONATED',
  'NO_SHOW',
  'CANCELLED_BY_SYSTEM',
] as const;

const messageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('request.changed'), payload: z.object({ requestId: z.string() }) }),
  z.object({
    event: z.literal('response.changed'),
    payload: z.object({
      requestId: z.string(),
      donorId: z.string(),
      responseId: z.string(),
      status: z.enum(RESPONSE_STATUSES),
    }),
  }),
  z.object({
    event: z.literal('donors.alerted'),
    payload: z.object({ requestId: z.string(), donorIds: z.array(z.string()) }),
  }),
]);

/** Worker side: publish forwarded events. Returns an unsubscribe function. */
export function forwardEventsToRedis(publisher: Redis): () => void {
  const offs = FORWARDED_EVENTS.map((event) => {
    const handler = (payload: unknown) => {
      publisher
        .publish(EVENTS_CHANNEL, JSON.stringify({ event, payload }))
        .catch((err: unknown) => logger.error({ err, event }, 'Event publish failed'));
    };
    requestEvents.on(event, handler);
    return () => requestEvents.off(event, handler);
  });
  return () => offs.forEach((off) => off());
}

/**
 * API side: re-emit events published by the worker. `subscriber` must be a dedicated connection
 * (a Redis connection in subscribe mode can't run other commands).
 */
export async function receiveEventsFromRedis(subscriber: Redis): Promise<() => Promise<void>> {
  const onMessage = (channel: string, raw: string) => {
    if (channel !== EVENTS_CHANNEL) return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return logger.warn('Ignoring malformed event message');
    }
    const parsed = messageSchema.safeParse(json);
    if (!parsed.success) return logger.warn({ issues: parsed.error.issues }, 'Ignoring invalid event message');
    const msg = parsed.data;
    switch (msg.event) {
      case 'request.changed':
        return void requestEvents.emit(msg.event, msg.payload);
      case 'response.changed':
        return void requestEvents.emit(msg.event, msg.payload);
      case 'donors.alerted':
        return void requestEvents.emit(msg.event, msg.payload);
    }
  };

  subscriber.on('message', onMessage);
  await subscriber.subscribe(EVENTS_CHANNEL);
  return async () => {
    subscriber.off('message', onMessage);
    await subscriber.unsubscribe(EVENTS_CHANNEL);
  };
}
