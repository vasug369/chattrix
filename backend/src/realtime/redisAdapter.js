import Redis from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';

/**
 * Socket.io Redis adapter: lets several API processes act as one Socket.io
 * server. An emit to a room on one process is published to Redis, and every
 * other process delivers it to the members of that room it holds.
 *
 * Needs two connections. A Redis connection that has run SUBSCRIBE can only
 * run subscribe commands from then on, so publishing needs its own.
 *
 * Failure policy: Redis being down must never take the API down.
 * - Boot does not wait for Redis. The adapter is attached at once and the
 *   clients keep reconnecting in the background.
 * - While Redis is unreachable, emits still reach sockets on the same process.
 *   Emits to other processes are dropped, not queued: a queue would replay
 *   stale typing and presence events minutes later. Messages and
 *   notifications are in MongoDB either way, and clients refetch them.
 * - The subscriber re-subscribes by itself when Redis comes back.
 */

const RETRY_CAP_MS = 5_000;

/** Exponential backoff, capped. ioredis calls this before each reconnect. */
const retryStrategy = (attempt) => Math.min(2 ** attempt * 50, RETRY_CAP_MS);

/**
 * Log transitions only. ioredis emits `error` on every failed reconnect, which
 * during an outage would be one line every few seconds per connection.
 */
const watch = (client, name) => {
  let down = false;
  client.on('error', (err) => {
    if (down) return;
    down = true;
    console.error(`Redis ${name}: connection lost (${err.code || err.message}). Retrying.`);
  });
  client.on('ready', () => {
    if (!down) return;
    down = false;
    console.warn(`Redis ${name}: reconnected.`);
  });
};

/**
 * The adapter publishes with `pubClient.publish(...)` and never handles the
 * returned promise. If that promise rejects, Node treats it as an unhandled
 * rejection and exits the process. Catching it here turns "Redis is down" into
 * "this one cross-process emit was dropped".
 */
const swallowPublishErrors = (client) => {
  const publish = client.publish.bind(client);
  client.publish = (...args) => publish(...args).catch(() => 0);
  return client;
};

/**
 * Same problem on the subscriber: the adapter calls (p)subscribe in its
 * constructor and (p)unsubscribe on close, and handles neither promise. Those
 * commands wait in the offline queue while Redis is unreachable, and
 * disconnect() fails every one of them with "Connection is closed", which used
 * to surface as unhandled rejections on shutdown.
 *
 * A failure after close() is expected and ignored. Any other failure (for
 * example a Redis ACL refusing SUBSCRIBE) means cross-process delivery is
 * broken, so it is logged. ioredis re-subscribes by itself after a reconnect.
 */
const SUBSCRIBER_COMMANDS = ['subscribe', 'psubscribe', 'unsubscribe', 'punsubscribe'];

const guardSubscriberCommands = (client) => {
  for (const name of SUBSCRIBER_COMMANDS) {
    const command = client[name].bind(client);
    client[name] = (...args) =>
      command(...args).catch((err) => {
        if (client.status === 'end') return;
        console.error(`Redis subscriber: ${name.toUpperCase()} failed (${err.message}).`);
      });
  }
  return client;
};

/**
 * Create the two Redis connections and attach the adapter to `io`.
 *
 * @param {import('socket.io').Server} io
 * @param {string} url redis:// or rediss:// URL
 * @returns {{ pubClient: Redis, subClient: Redis, close: () => Promise<void> }}
 */
export const attachRedisAdapter = (io, url) => {
  const pubClient = swallowPublishErrors(
    new Redis(url, {
      retryStrategy,
      // Fail a publish at once while disconnected instead of queueing it.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    })
  );

  // The subscriber keeps the offline queue: the adapter issues SUBSCRIBE in
  // its constructor, which may run before the first connection is up.
  const subClient = guardSubscriberCommands(
    new Redis(url, { retryStrategy, maxRetriesPerRequest: null })
  );

  watch(pubClient, 'publisher');
  watch(subClient, 'subscriber');

  io.adapter(createAdapter(pubClient, subClient));

  return {
    pubClient,
    subClient,
    // disconnect(), not quit(): QUIT is a command, and while Redis is down the
    // subscriber would queue it forever and hang shutdown. Pub/sub has
    // nothing to flush, so closing the sockets outright loses nothing.
    close: async () => {
      pubClient.disconnect();
      subClient.disconnect();
    },
  };
};

/** Boot log line, so a deploy log shows which mode each process is in. */
export const describeRedisSetup = (url) => {
  if (!url) return 'Realtime: single instance (no REDIS_URL, in-memory adapter)';
  // Never print the password part of the URL.
  const { protocol, hostname, port } = new URL(url);
  return `Realtime: Redis adapter -> ${protocol}//${hostname}:${port || 6379}`;
};
