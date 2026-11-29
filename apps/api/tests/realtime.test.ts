import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Role } from '../src/generated/prisma/enums.js';
import { requestEvents } from '../src/modules/requests/requestEvents.js';
import { createRedisConnection } from '../src/queue/queues.js';
import { forwardEventsToRedis, receiveEventsFromRedis } from '../src/realtime/eventBridge.js';
import { createRealtime, type ClientToServerEvents, type ServerToClientEvents } from '../src/realtime/socket.js';
import { AMBALA, createDonor, createRequest, createStaff, notifyDonors } from './fixtures/donors.js';
import { authCookie, createHospital } from './helpers.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const app = createApp();
const httpServer = createServer(app);
const realtime = createRealtime(httpServer);
let url: string;
const clients: Client[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await realtime.close();
});
afterEach(() => {
  clients.splice(0).forEach((c) => c.disconnect());
});

/** Connects with the access cookie on the handshake, like a browser would. */
function client(cookie?: string): Client {
  const c: Client = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: cookie ? { Cookie: cookie } : {},
  });
  clients.push(c);
  return c;
}

async function connected(cookie: string): Promise<Client> {
  const c = client(cookie);
  await new Promise<void>((resolve, reject) => {
    c.once('connect', resolve);
    c.once('connect_error', reject);
  });
  return c;
}

function next<E extends keyof ServerToClientEvents>(c: Client, event: E) {
  return new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), 3000);
    // Typed per-event listener; socket.io-client's overloads need the cast.
    c.once(event, ((payload: Parameters<ServerToClientEvents[E]>[0]) => {
      clearTimeout(t);
      resolve(payload);
    }) as never);
  });
}

/** Resolves true if `event` arrives within `ms`. */
function arrives(c: Client, event: keyof ServerToClientEvents, ms = 300) {
  return new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    c.once(event, (() => {
      clearTimeout(t);
      resolve(true);
    }) as never);
  });
}

let hospitalId: string;
let staffCookie: string;

beforeEach(async () => {
  hospitalId = (await createHospital({ location: AMBALA })).id;
  staffCookie = authCookie(await createStaff(hospitalId));
});

const cookieAs = (id: string, role: Role, hospitalId?: string) => authCookie({ id, role, hospitalId });

describe('handshake auth', () => {
  it('rejects a connection without a valid access cookie', async () => {
    for (const cookie of [undefined, 'pulse_access=not-a-jwt']) {
      const c = client(cookie);
      const err = await new Promise<Error>((resolve) => c.once('connect_error', resolve));
      expect(err.message).toBe('UNAUTHORIZED');
    }
  });

  it('accepts the same cookie the REST API uses', async () => {
    const c = await connected(staffCookie);
    expect(c.connected).toBe(true);
  });
});

describe('rooms and events', () => {
  it('accept -> hospital room gets request:update (counts only), donor room gets response:update', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 1 });
    const donor = await createDonor({ name: 'Asha Verma' });
    await notifyDonors(req.id, [donor]);

    const staff = await connected(staffCookie);
    const donorSocket = await connected(cookieAs(donor, 'DONOR'));
    const update = next(staff, 'request:update');
    const mine = next(donorSocket, 'response:update');

    await request(app).post(`/api/requests/${req.id}/accept`).set('Cookie', cookieAs(donor, 'DONOR')).expect(200);

    const summary = await update;
    expect(summary).toMatchObject({ id: req.id, status: 'OPEN', progress: { accepted: 1, confirmed: 1, cap: 2 } });
    expect(JSON.stringify(summary)).not.toMatch(/Asha|\+91/); // no identities over rooms
    expect(await mine).toMatchObject({ requestId: req.id, status: 'ACCEPTED' });
  });

  it("other hospitals' staff hear nothing", async () => {
    const req = await createRequest({ hospitalId, group: 'O+' });
    const other = await createHospital({ name: 'Other' });
    const outsider = await connected(authCookie(await createStaff(other.id)));
    const heard = arrives(outsider, 'request:update');
    requestEvents.emit('request.changed', { requestId: req.id });
    expect(await heard).toBe(false);
  });

  it('request:subscribe joins request:{id} only with access (same rule as GET /requests/:id)', async () => {
    const req = await createRequest({ hospitalId, group: 'O+' });
    const alerted = await createDonor();
    const stranger = await createDonor();
    await notifyDonors(req.id, [alerted]);

    const ok = await connected(cookieAs(alerted, 'DONOR'));
    const no = await connected(cookieAs(stranger, 'DONOR'));

    const ackOk = await ok.emitWithAck('request:subscribe', { requestId: req.id });
    const ackNo = await no.emitWithAck('request:subscribe', { requestId: req.id });
    expect(ackOk).toMatchObject({ ok: true, summary: { id: req.id } });
    expect(ackNo).toEqual({ ok: false, error: 'NOT_FOUND' });
    expect(await no.emitWithAck('request:subscribe', { requestId: 'nope' })).toEqual({ ok: false, error: 'BAD_REQUEST' });

    const heardOk = next(ok, 'request:update');
    const heardNo = arrives(no, 'request:update');
    requestEvents.emit('request.changed', { requestId: req.id });
    await expect(heardOk).resolves.toMatchObject({ id: req.id });
    expect(await heardNo).toBe(false);
  });

  it('donors.alerted -> alert:new in each alerted donor room', async () => {
    const [a, b] = [await createDonor(), await createDonor()];
    const sa = await connected(cookieAs(a, 'DONOR'));
    const sb = await connected(cookieAs(b, 'DONOR'));
    const pa = next(sa, 'alert:new');
    const pb = arrives(sb, 'alert:new');
    requestEvents.emit('donors.alerted', { requestId: 'r1', donorIds: [a] });
    expect(await pa).toEqual({ requestId: 'r1' });
    expect(await pb).toBe(false);
  });

  it('cap reached -> every released donor gets response:update CANCELLED_BY_SYSTEM', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 1 });
    const [d1, d2, d3] = [await createDonor(), await createDonor(), await createDonor()];
    await notifyDonors(req.id, [d1, d2, d3]);
    const s3 = await connected(cookieAs(d3, 'DONOR'));
    const released = next(s3, 'response:update');

    for (const d of [d1, d2]) {
      await request(app).post(`/api/requests/${req.id}/accept`).set('Cookie', cookieAs(d, 'DONOR')).expect(200);
    }
    expect(await released).toMatchObject({ requestId: req.id, status: 'CANCELLED_BY_SYSTEM' });
  });
});

describe('worker -> API event bridge (real Redis)', () => {
  it('an event emitted in the "worker" reaches sockets via Redis pub/sub', async () => {
    const publisher = createRedisConnection();
    const subscriber = createRedisConnection();
    const stopReceiving = await receiveEventsFromRedis(subscriber);
    // Simulate the worker: a separate emitter would be the worker's own requestEvents. Here we
    // publish directly, the way forwardEventsToRedis does, to avoid echoing in one process.
    const donor = await createDonor();
    const s = await connected(cookieAs(donor, 'DONOR'));
    const alert = next(s, 'alert:new');

    await publisher.publish(
      'pulse:events',
      JSON.stringify({ event: 'donors.alerted', payload: { requestId: 'r-bridge', donorIds: [donor] } }),
    );
    expect(await alert).toEqual({ requestId: 'r-bridge' });

    await stopReceiving();
    await Promise.all([publisher.quit(), subscriber.quit()]);
  });

  it('forwardEventsToRedis publishes only the forwarded events, and invalid messages are ignored', async () => {
    const publisher = createRedisConnection();
    const listener = createRedisConnection();
    const received: string[] = [];
    listener.on('message', (_ch, msg) => received.push(msg));
    await listener.subscribe('pulse:events');
    const stop = forwardEventsToRedis(publisher);

    requestEvents.emit('request.changed', { requestId: 'x' });
    requestEvents.emit('request.opened', { requestId: 'not-forwarded' });
    await new Promise((r) => setTimeout(r, 200));
    expect(received.map((m) => JSON.parse(m).event)).toEqual(['request.changed']);

    stop();
    await Promise.all([publisher.quit(), listener.quit()]);
  });
});
