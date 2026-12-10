import { Server } from 'socket.io';
import env from '../config/env.js';
import { isBlockedBetween } from '../services/blockService.js';
import { socketAuthMiddleware } from './socketAuth.js';
import { attachRedisAdapter } from './redisAdapter.js';

/**
 * Socket.io lives here rather than in server.js so that importing the Express
 * app does not start an HTTP listener.
 *
 * messageController used to `import { io } from '../server.js'`, which meant
 * any test that imported a route also bound a port and opened a Mongo
 * connection. Handlers now depend on this module instead, and it is a no-op
 * until initSocket() is called.
 */

/** @type {import('socket.io').Server | null} */
let io = null;

/** userId -> Set of socket ids (a user may have several tabs open). */
const userSockets = new Map();

/**
 * Every socket joins a room named after its session (jti).
 *
 * The handshake is authenticated, but only once. Without this, a socket opened
 * before a session was revoked stayed connected indefinitely: the device could
 * no longer act (every HTTP request 401s) but carried on *receiving* — live
 * notifications and incoming direct messages — until the user happened to
 * reload. Signing a device out has to close its socket too.
 *
 * A room rather than a map, because the revoke request may be handled by a
 * different API process than the one holding the socket. Rooms are what the
 * Redis adapter shares between processes; a map in this process is not.
 */
export const sessionRoom = (jti) => `session:${jti}`;

/**
 * Presence wire format.
 *
 * `sync` carries the whole online list and goes to one socket, on connect.
 * `online`/`offline` carry a single user id and go to everyone, and only when
 * a user actually crosses the online boundary — not on every extra tab.
 */
export const PRESENCE_SYNC = 'presence:sync';
export const PRESENCE_ONLINE = 'presence:online';
export const PRESENCE_OFFLINE = 'presence:offline';

/** Redis connections when the adapter is on; null in single-instance mode. */
let redis = null;

/**
 * @param {import('http').Server} httpServer
 * @param {{ redisUrl?: string }} [options] Redis to use for the adapter.
 *   Defaults to REDIS_URL. Without one, socket state stays in this process.
 */
export const initSocket = (
    httpServer,
    { redisUrl = env.redisEnabled ? env.REDIS_URL : undefined } = {}
) => {
    io = new Server(httpServer, {
        cors: {
            origin: env.corsOrigins,
            methods: ['GET', 'POST'],
            credentials: true,
        },
    });

    // Room emits (messages, notifications, typing, presence broadcasts) then
    // reach sockets held by every API process, not only this one.
    if (redisUrl) redis = attachRedisAdapter(io, redisUrl);

    // Rejects the connection before `connection` ever fires if the handshake
    // cookie is missing, invalid, or names a revoked session.
    io.use(socketAuthMiddleware);

    io.on('connection', (socket) => {
        // Set by socketAuthMiddleware from the verified token. Reading
        // handshake.query.userId here instead was the vulnerability: it let a
        // client pick whose events it received.
        const userId = socket.userId;
        if (!userId) {
            socket.disconnect(true);
            return;
        }

        // Whether this connection is what brings the user online, as opposed
        // to a second tab for someone already connected. Has to be read before
        // the socket is recorded, and it is what keeps the delta below from
        // firing once per tab.
        const isFirstSocket = !userSockets.has(userId);

        if (isFirstSocket) userSockets.set(userId, new Set());
        userSockets.get(userId).add(socket.id);
        socket.join(roomFor(userId));

        // Track by session as well as by user, so one device can be cut off
        // without disturbing the user's other devices.
        if (socket.sessionJti) socket.join(sessionRoom(socket.sessionJti));

        // Presence: one snapshot to the socket that just arrived, then single
        // user ids to everyone else as people come and go.
        //
        // This was an io.emit() of the entire online list on every connect and
        // every disconnect, which costs N ids delivered to N recipients. At 100
        // users online that is ~270KB per connect; at 1000 it is ~27MB, and
        // ordinary tab churn saturates the instance's network long before
        // anything else on the box is under load.
        //
        // The list still goes out under the old event name, but only to the
        // socket that just connected. A tab left open across this deploy gets a
        // correct list once and then stops updating, rather than showing nobody.
        const snapshot = [...userSockets.keys()];
        socket.emit(PRESENCE_SYNC, snapshot);
        socket.emit('getOnlineUsers', snapshot);

        if (isFirstSocket) socket.broadcast.emit(PRESENCE_ONLINE, userId);

        // Typing signals are relayed only between people who haven't blocked
        // each other. A failed lookup drops the signal rather than the socket.
        const relayTyping = (event) => async ({ to } = {}) => {
            try {
                if (to && !(await isBlockedBetween(userId, to))) {
                    io.to(roomFor(to)).emit(event, { from: userId });
                }
            } catch {
                // Invalid id or a database hiccup: a lost typing hint is harmless.
            }
        };
        socket.on('typing', relayTyping('typing'));
        socket.on('stopTyping', relayTyping('stopTyping'));

        socket.on('disconnect', () => {
            const sockets = userSockets.get(userId);
            if (!sockets) return;
            sockets.delete(socket.id);
            // Only report the user offline once their last tab closes —
            // the previous single-socket map marked them offline on the first
            // disconnect even if other tabs were still connected.
            if (sockets.size === 0) {
                userSockets.delete(userId);
                io?.emit(PRESENCE_OFFLINE, userId);
            }
        });
    });

    return io;
};

const roomFor = (userId) => `user:${userId}`;

export const getOnlineUserIds = () => [...userSockets.keys()];

export const isUserOnline = (userId) => userSockets.has(String(userId));

/** Emit to every socket a user has open. Safe before initSocket(). */
export const emitToUser = (userId, event, payload) => {
    if (!io || !userId) return false;
    io.to(roomFor(String(userId))).emit(event, payload);
    return true;
};

export const getIO = () => io;

/**
 * Close every socket belonging to a revoked session.
 *
 * Called whenever a session is revoked, so a signed-out device stops receiving
 * events immediately rather than at its next reload. The client is told why
 * before the socket closes, so it can drop to the login screen instead of
 * silently reconnecting in a loop.
 *
 * Works across processes: both the notice and the disconnect are room
 * operations, which the Redis adapter forwards to every API process. Redis
 * delivers one connection's messages in order, so the notice reaches the
 * device before its socket closes on any process.
 *
 * @returns {number} sockets closed on this process. Sockets on other
 *   processes are closed too, but cannot be counted synchronously.
 */
export const disconnectSession = (jti) => {
    if (!io || !jti) return 0;

    const room = sessionRoom(jti);
    const local = io.sockets.adapter.rooms.get(room)?.size ?? 0;

    io.to(room).emit('session:revoked', { reason: 'This device was signed out' });
    io.in(room).disconnectSockets(true);

    return local;
};

/** Close the Redis connections, if any. Called on shutdown. */
export const closeSocketRedis = async () => {
    if (!redis) return;
    const { close } = redis;
    redis = null;
    await close();
};

/** Test helper — drops state between suites. */
export const resetSocketState = () => {
    userSockets.clear();
    io = null;
};
