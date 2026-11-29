import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { ResponseStatus } from '../generated/prisma/enums.js';
import { logger } from '../lib/logger.js';
import { ACCESS_COOKIE, verifyAccessToken } from '../modules/auth/tokens.js';
import { getRequestSummary, type RequestSummary } from '../modules/requests/progress.js';
import { requestEvents, type RequestEventMap } from '../modules/requests/requestEvents.js';
import { canAccessRequest } from '../modules/requests/requests.service.js';
import type { AuthUser } from '../types/express.js';

/*
 * Socket.io, SPEC.md section 8. Rooms:
 *   donor:{userId}     joined automatically by DONOR sockets
 *   hospital:{id}      joined automatically by HOSPITAL_STAFF sockets
 *   request:{id}       joined on "request:subscribe", after the same access check as GET /requests/:id
 *
 * Broadcast payloads carry ids, statuses and counts only. Donor names/phones never go over a room:
 * clients that are allowed to see them refetch GET /requests/:id, which applies the privacy rules.
 */

export interface ServerToClientEvents {
  'request:update': (summary: RequestSummary) => void;
  'response:update': (payload: { requestId: string; responseId: string; status: ResponseStatus }) => void;
  'alert:new': (payload: { requestId: string }) => void;
}

type Ack = (result: { ok: true; summary: RequestSummary } | { ok: false; error: string }) => void;

export interface ClientToServerEvents {
  'request:subscribe': (payload: { requestId: string }, ack: Ack) => void;
  'request:unsubscribe': (payload: { requestId: string }) => void;
}

interface SocketData {
  user: AuthUser;
}

type PulseServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type PulseSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export const rooms = {
  donor: (userId: string) => `donor:${userId}`,
  hospital: (hospitalId: string) => `hospital:${hospitalId}`,
  request: (requestId: string) => `request:${requestId}`,
};

/** Reads the access-token cookie from the handshake (browsers send cookies on the WS upgrade). */
function readAccessCookie(cookieHeader: string | undefined): string | undefined {
  for (const part of cookieHeader?.split(';') ?? []) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ACCESS_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

const subscribePayload = z.object({ requestId: z.uuid() });

export function createRealtime(httpServer: HttpServer) {
  const io: PulseServer = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  });

  // JWT auth on the handshake: same cookie and verification as the REST API.
  io.use((socket, next) => {
    const token = readAccessCookie(socket.request.headers.cookie);
    const user = token ? verifyAccessToken(token) : null;
    if (!user) return next(new Error('UNAUTHORIZED'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket: PulseSocket) => {
    const { user } = socket.data;
    if (user.role === 'DONOR') void socket.join(rooms.donor(user.id));
    if (user.role === 'HOSPITAL_STAFF' && user.hospitalId) void socket.join(rooms.hospital(user.hospitalId));

    socket.on('request:subscribe', async (payload, ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => {};
      const parsed = subscribePayload.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, error: 'BAD_REQUEST' });
      const { requestId } = parsed.data;
      try {
        const summary = (await canAccessRequest(user, requestId)) ? await getRequestSummary(requestId) : null;
        if (!summary) return reply({ ok: false, error: 'NOT_FOUND' });
        await socket.join(rooms.request(requestId));
        reply({ ok: true, summary });
      } catch (err) {
        logger.error({ err, requestId }, 'request:subscribe failed');
        reply({ ok: false, error: 'INTERNAL' });
      }
    });

    socket.on('request:unsubscribe', (payload) => {
      const parsed = subscribePayload.safeParse(payload);
      if (parsed.success) void socket.leave(rooms.request(parsed.data.requestId));
    });
  });

  // Domain events -> rooms. Listeners never throw (they'd become unhandled rejections).
  const onRequestChanged = ({ requestId }: RequestEventMap['request.changed'][0]) => {
    getRequestSummary(requestId)
      .then((summary) => {
        if (summary) io.to([rooms.hospital(summary.hospitalId), rooms.request(requestId)]).emit('request:update', summary);
      })
      .catch((err: unknown) => logger.error({ err, requestId }, 'request:update emit failed'));
  };
  const onResponseChanged = ({ requestId, donorId, responseId, status }: RequestEventMap['response.changed'][0]) => {
    io.to(rooms.donor(donorId)).emit('response:update', { requestId, responseId, status });
  };
  const onDonorsAlerted = ({ requestId, donorIds }: RequestEventMap['donors.alerted'][0]) => {
    if (donorIds.length > 0) io.to(donorIds.map(rooms.donor)).emit('alert:new', { requestId });
  };

  requestEvents.on('request.changed', onRequestChanged);
  requestEvents.on('response.changed', onResponseChanged);
  requestEvents.on('donors.alerted', onDonorsAlerted);

  return {
    io,
    async close() {
      requestEvents.off('request.changed', onRequestChanged);
      requestEvents.off('response.changed', onResponseChanged);
      requestEvents.off('donors.alerted', onDonorsAlerted);
      await io.close();
    },
  };
}
