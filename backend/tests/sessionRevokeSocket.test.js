import { createServer } from 'http';

import { Server } from 'socket.io';
import { io as connectClient } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import app from '../src/app.js';
import { closeSocketRedis, initSocket, resetSocketState, sessionRoom } from '../src/realtime/socket.js';
import { attachRedisAdapter } from '../src/realtime/redisAdapter.js';
import { socketAuthMiddleware } from '../src/realtime/socketAuth.js';
import { createUser } from './helpers.js';

/**
 * Signing a device out closes that device's live socket, and only that one,
 * whichever API process holds it.
 *
 * The cross-process case needs Redis (TEST_REDIS_URL); it is skipped without.
 */

const REDIS_URL = process.env.TEST_REDIS_URL;

let server;
let url;

beforeAll(async () => {
  server = createServer(app);
  initSocket(server, { redisUrl: REDIS_URL });
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://localhost:${server.address().port}`;
});

afterAll(async () => {
  await closeSocketRedis();
  resetSocketState();
  await new Promise((resolve) => server.close(resolve));
});

const cleanup = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()();
});

/** Log in as a second device; returns its Cookie header. */
const loginDevice = async (payload) => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: payload.email, password: payload.password })
    .expect(200);
  return res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
};

const connect = (target, cookie) =>
  new Promise((resolve, reject) => {
    const client = connectClient(target, {
      extraHeaders: { Cookie: cookie },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    cleanup.push(async () => client.disconnect());
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });

/** Resolves with the revoke notice and the disconnect, or nulls on timeout. */
const watchRevoke = (client, ms = 2_000) =>
  new Promise((resolve) => {
    const seen = { notice: null, disconnected: false };
    const timer = setTimeout(() => resolve(seen), ms);
    client.once('session:revoked', (p) => {
      seen.notice = p;
    });
    client.once('disconnect', () => {
      seen.disconnected = true;
      clearTimeout(timer);
      // Let a notice that arrived in the same tick be recorded first.
      setTimeout(() => resolve(seen), 20);
    });
  });

describe('signing a device out closes its socket', () => {
  it('closes the revoked device and leaves the signed-in one connected', async () => {
    const { payload } = await createUser();
    const laptopCookie = await loginDevice(payload);
    const phoneCookie = await loginDevice(payload);
    const laptop = await connect(url, laptopCookie);
    const phone = await connect(url, phoneCookie);

    const phoneResult = watchRevoke(phone);
    const laptopResult = watchRevoke(laptop, 500);
    // "Sign out all other devices", pressed on the laptop.
    await request(app).delete('/api/auth/sessions').set('Cookie', laptopCookie).expect(200);

    const { notice, disconnected } = await phoneResult;
    expect(notice).toEqual({ reason: 'This device was signed out' });
    expect(disconnected).toBe(true);

    const untouched = await laptopResult;
    expect(untouched.notice).toBeNull();
    expect(laptop.connected).toBe(true);
  });
});

describe.skipIf(!REDIS_URL)('across two processes sharing one Redis', () => {
  it('closes a socket held by another process when the revoke is handled here', async () => {
    // "Process B": a second Socket.io server with the same auth and the same
    // session room, sharing Redis with the app server above ("process A").
    const httpB = createServer();
    const ioB = new Server(httpB);
    const redisB = attachRedisAdapter(ioB, REDIS_URL);
    ioB.use(socketAuthMiddleware);
    ioB.on('connection', (socket) => socket.join(sessionRoom(socket.sessionJti)));
    await new Promise((resolve) => httpB.listen(0, resolve));
    cleanup.push(async () => {
      ioB.close();
      await redisB.close();
    });
    await new Promise((r) => (redisB.subClient.status === 'ready' ? r() : redisB.subClient.once('ready', r)));
    await new Promise((r) => setTimeout(r, 100));

    const { agent, payload } = await createUser();
    const phoneCookie = await loginDevice(payload);
    const phoneOnB = await connect(`http://localhost:${httpB.address().port}`, phoneCookie);

    const result = watchRevoke(phoneOnB, 3_000);
    // Handled by the app (process A), which holds no socket for the phone.
    await agent.delete('/api/auth/sessions').expect(200);

    const { notice, disconnected } = await result;
    expect(notice).toEqual({ reason: 'This device was signed out' });
    expect(disconnected).toBe(true);
  });
});
