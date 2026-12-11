import { createServer } from 'http';

import { Server } from 'socket.io';
import { io as connectClient } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';

import { attachRedisAdapter, describeRedisSetup } from '../src/realtime/redisAdapter.js';

/**
 * The Socket.io Redis adapter, tested with real Socket.io servers.
 *
 * The cross-server test needs a Redis. CI provides one through TEST_REDIS_URL;
 * locally run `docker compose up -d redis` and set
 * TEST_REDIS_URL=redis://127.0.0.1:6379. Without it that test is skipped.
 */

const REDIS_URL = process.env.TEST_REDIS_URL;
const cleanup = [];

afterEach(async () => {
  while (cleanup.length) await cleanup.pop()();
});

/** A bare Socket.io server on a random port, closed after the test. */
const startServer = async (redisUrl) => {
  const http = createServer();
  const io = new Server(http);
  const redis = redisUrl ? attachRedisAdapter(io, redisUrl) : null;
  await new Promise((resolve) => http.listen(0, resolve));
  cleanup.push(async () => {
    io.close();
    await redis?.close();
  });
  return { io, redis, url: `http://localhost:${http.address().port}` };
};

const connect = (url) =>
  new Promise((resolve, reject) => {
    const client = connectClient(url, { transports: ['websocket'], forceNew: true });
    cleanup.push(async () => client.disconnect());
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });

const nextEvent = (client, event, ms = 2_000) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    client.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

/** Resolves once a server's subscriber has subscribed, so no publish is missed. */
const subscribed = (server) =>
  new Promise((resolve) => {
    if (server.redis.subClient.status === 'ready') return setTimeout(resolve, 50);
    server.redis.subClient.once('ready', () => setTimeout(resolve, 50));
  });

describe('describeRedisSetup', () => {
  it('reports single-instance mode without a URL', () => {
    expect(describeRedisSetup(undefined)).toMatch(/single instance/);
  });

  it('never prints the Redis password', () => {
    const line = describeRedisSetup('redis://:s3cret-pass@10.0.0.5:6380');
    expect(line).toContain('10.0.0.5:6380');
    expect(line).not.toContain('s3cret-pass');
  });
});

describe('Redis unavailable', () => {
  it('drops cross-server emits without an unhandled rejection', async () => {
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    cleanup.push(async () => process.off('unhandledRejection', onRejection));

    // Nothing listens on port 1: every connection attempt is refused.
    const server = await startServer('redis://127.0.0.1:1');
    const client = await connect(server.url);
    server.io.of('/').sockets.forEach((s) => s.join('room'));

    const local = nextEvent(client, 'hello');
    server.io.to('room').emit('hello', 'still local');

    // The socket on this server is still reached...
    expect(await local).toBe('still local');
    // ...and the failed publish to Redis is swallowed, not thrown at Node.
    await new Promise((r) => setTimeout(r, 300));
    expect(rejections).toEqual([]);
  });

  it('shuts down without an unhandled rejection while still connecting', async () => {
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);

    // SUBSCRIBE waits in the offline queue because Redis never answers.
    // Closing then fails it with "Connection is closed"; the adapter does not
    // handle that promise, so it must not escape to Node.
    const io = new Server();
    const redis = attachRedisAdapter(io, 'redis://127.0.0.1:1');
    // What io.close() does to the adapter: UNSUBSCRIBE, also left unhandled.
    await io.of('/').adapter.close();
    await redis.close();

    await new Promise((r) => setTimeout(r, 300));
    process.off('unhandledRejection', onRejection);
    expect(rejections.map((e) => e.message)).toEqual([]);
  });
});

describe.skipIf(!REDIS_URL)('across two servers sharing one Redis', () => {
  it('delivers a room emit from server A to a client on server B', async () => {
    const a = await startServer(REDIS_URL);
    const b = await startServer(REDIS_URL);
    await Promise.all([subscribed(a), subscribed(b)]);

    b.io.on('connection', (socket) => socket.join('user:42'));
    const client = await connect(b.url);
    await new Promise((r) => setTimeout(r, 50));

    const received = nextEvent(client, 'newMessage');
    a.io.to('user:42').emit('newMessage', { text: 'from A' });

    expect(await received).toEqual({ text: 'from A' });
  });

  it('does not deliver to a client outside the room', async () => {
    const a = await startServer(REDIS_URL);
    const b = await startServer(REDIS_URL);
    await Promise.all([subscribed(a), subscribed(b)]);

    const client = await connect(b.url);
    const received = nextEvent(client, 'newMessage', 500);
    a.io.to('user:someone-else').emit('newMessage', { text: 'private' });

    expect(await received).toBeNull();
  });

  it('without the adapter, a client on B misses an emit from A', async () => {
    const a = await startServer(undefined);
    const b = await startServer(undefined);

    b.io.on('connection', (socket) => socket.join('user:42'));
    const client = await connect(b.url);
    await new Promise((r) => setTimeout(r, 50));

    const received = nextEvent(client, 'newMessage', 500);
    a.io.to('user:42').emit('newMessage', { text: 'from A' });

    expect(await received).toBeNull();
  });
});
