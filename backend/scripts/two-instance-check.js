/**
 * Two-instance check for the Socket.io Redis adapter.
 *
 * Proves that live events cross between two API processes. Run it against two
 * servers that share one MongoDB and one Redis:
 *
 *   docker compose up -d redis
 *   npm run seed                                   # demo users, once
 *   # terminal 1
 *   PORT=3001 REDIS_URL=redis://127.0.0.1:6379 MONGO_URI=mongodb://127.0.0.1:27017/chattrix_local npm start
 *   # terminal 2
 *   PORT=3002 REDIS_URL=redis://127.0.0.1:6379 MONGO_URI=mongodb://127.0.0.1:27017/chattrix_local npm start
 *   # terminal 3
 *   node scripts/two-instance-check.js
 *
 * Uses the seeded demo accounts (aanya, rohan). Local only: it refuses any
 * server that is not on localhost.
 *
 * Checks marked "known gap" describe single-process state that the adapter
 * does not share (presence and device sign-out). They are reported, not
 * failed, until distributed presence lands.
 */
import { io as connect } from 'socket.io-client';

const A = process.env.SERVER_A || 'http://localhost:3001';
const B = process.env.SERVER_B || 'http://localhost:3002';
const ORIGIN = process.env.CHECK_ORIGIN || 'http://localhost:5173';
const PASSWORD = 'DemoPassw0rd'; // scripts/seed.js DEMO_PASSWORD
const WAIT_MS = 3_000;

for (const url of [A, B]) {
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    console.error(`Refusing to run against ${url}: local servers only.`);
    process.exit(2);
  }
}

const results = [];
const record = (name, ok, detail = '', kind = 'check') => {
  results.push({ name, ok, detail, kind });
  const tag = ok ? 'PASS' : kind === 'gap' ? 'GAP ' : 'FAIL';
  console.log(`${tag}  ${name}${detail ? `  (${detail})` : ''}`);
};

/** Log in over HTTP; returns the user id and a Cookie header. */
const login = async (base, key) => {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ email: `${key}@chattrix.local`, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`login ${key} on ${base}: ${res.status}. Run npm run seed?`);
  const body = await res.json();
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { id: String(body.data.id), cookie };
};

const api = (base, cookie, method, path, body) =>
  fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

/** Connect a socket and resolve once its presence snapshot arrives. */
const open = (base, cookie, label) =>
  new Promise((resolve, reject) => {
    const s = connect(base, {
      extraHeaders: { Cookie: cookie },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    s.label = label;
    s.events = [];
    s.onAny((event, payload) => s.events.push({ event, payload, at: Date.now() }));
    s.once('presence:sync', (list) => resolve(Object.assign(s, { snapshot: list })));
    s.once('connect_error', (e) => reject(new Error(`${label}: ${e.message}`)));
  });

/** Wait until `socket` has received an event matching `test`, or time out. */
const waitFor = (socket, event, test = () => true, ms = WAIT_MS) =>
  new Promise((resolve) => {
    const seen = socket.events.find((e) => e.event === event && test(e.payload));
    if (seen) return resolve(seen.payload);
    const handler = (payload) => {
      if (!test(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, ms);
    socket.on(event, handler);
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sockets = [];

try {
  for (const base of [A, B]) {
    const h = await fetch(`${base}/api/health`).then((r) => r.json());
    record(`server ${base} healthy`, h.status === 'ok');
  }

  // Aanya on A. Rohan has two devices (two logins, two sessions):
  // a phone on B and a laptop on A.
  const aanya = await login(A, 'aanya');
  const rohanPhone = await login(B, 'rohan');
  const rohanLaptop = await login(A, 'rohan');

  const aanyaA = await open(A, aanya.cookie, 'aanya@A');
  const rohanB = await open(B, rohanPhone.cookie, 'rohan-phone@B');
  sockets.push(aanyaA, rohanB);

  // 1. Message sent through A reaches a socket held by B.
  const text1 = `cross-node A->B ${Date.now()}`;
  const sent1 = await api(A, aanya.cookie, 'POST', `/messages/send/${rohanPhone.id}`, { message: text1 });
  const got1 = await waitFor(rohanB, 'newMessage', (m) => m.message === text1);
  record('message sent via A delivered live to user on B', sent1.status === 201 && Boolean(got1), `HTTP ${sent1.status}`);

  // 2. And the other way round.
  const text2 = `cross-node B->A ${Date.now()}`;
  await api(B, rohanPhone.cookie, 'POST', `/messages/send/${aanya.id}`, { message: text2 });
  const got2 = await waitFor(aanyaA, 'newMessage', (m) => m.message === text2);
  record('message sent via B delivered live to user on A', Boolean(got2));

  // 3. Persistence is unchanged: both messages are readable from either server.
  const hist = await api(B, aanya.cookie, 'GET', `/messages/${rohanPhone.id}?limit=10`).then((r) => r.json());
  const texts = JSON.stringify(hist);
  record('both messages persisted in MongoDB (read via B)', texts.includes(text1) && texts.includes(text2));

  // 4. Typing indicator relayed by A's socket handler to a socket on B.
  aanyaA.emit('typing', { to: rohanPhone.id });
  const typing = await waitFor(rohanB, 'typing', (p) => p?.from === aanya.id);
  record('typing indicator crosses A -> B', Boolean(typing));

  // 5. Multiple devices on different servers both receive one message.
  const rohanA = await open(A, rohanLaptop.cookie, 'rohan-laptop@A');
  sockets.push(rohanA);
  const text3 = `multi-device ${Date.now()}`;
  await api(A, aanya.cookie, 'POST', `/messages/send/${rohanPhone.id}`, { message: text3 });
  const [onB, onA] = await Promise.all([
    waitFor(rohanB, 'newMessage', (m) => m.message === text3),
    waitFor(rohanA, 'newMessage', (m) => m.message === text3),
  ]);
  record('message reaches both devices (one on A, one on B)', Boolean(onA && onB), `A:${!!onA} B:${!!onB}`);

  // 6. Reconnect: drop the phone's socket, reconnect to B, deliver again.
  rohanB.disconnect();
  await sleep(300);
  const rohanB2 = await open(B, rohanPhone.cookie, 'rohan-phone@B (reconnected)');
  sockets.push(rohanB2);
  const text4 = `after-reconnect ${Date.now()}`;
  await api(A, aanya.cookie, 'POST', `/messages/send/${rohanPhone.id}`, { message: text4 });
  record('delivery works after a reconnect', Boolean(await waitFor(rohanB2, 'newMessage', (m) => m.message === text4)));

  // 7. Presence snapshot. A socket on B should see Aanya (on A) online.
  const watcherB = await open(B, rohanPhone.cookie, 'watcher@B');
  sockets.push(watcherB);
  record(
    'known gap: presence snapshot on B includes a user connected only to A',
    watcherB.snapshot.includes(aanya.id),
    `snapshot has ${watcherB.snapshot.length} id(s)`,
    'gap'
  );

  // 8. Presence offline. Rohan still has sockets open on A; closing all his
  // sockets on B should NOT mark him offline.
  aanyaA.events.length = 0;
  rohanB2.disconnect();
  watcherB.disconnect();
  const falseOffline = await waitFor(aanyaA, 'presence:offline', (id) => id === rohanPhone.id, 1_500);
  record(
    'known gap: user stays online while a device on another server is connected',
    !falseOffline,
    falseOffline ? 'Aanya was told Rohan went offline' : '',
    'gap'
  );

  // 9. Device sign-out across servers. The laptop (session on A) signs out
  // the phone, then the phone reconnects to B. Revoking runs on A, so the
  // phone's socket on B must be closed by A.
  const phoneAgain = await open(B, rohanPhone.cookie, 'rohan-phone@B (for revoke)');
  sockets.push(phoneAgain);
  const revoked = waitFor(phoneAgain, 'session:revoked');
  const del = await api(A, rohanLaptop.cookie, 'DELETE', '/auth/sessions');
  const gotRevoke = await revoked;
  record(
    'known gap: signing a device out closes its socket on the other server',
    Boolean(gotRevoke) || phoneAgain.disconnected,
    `HTTP ${del.status}, socket still connected: ${phoneAgain.connected}`,
    'gap'
  );
} catch (err) {
  record('run', false, err.message);
} finally {
  for (const s of sockets) s.disconnect();
}

const failed = results.filter((r) => !r.ok && r.kind === 'check');
const gaps = results.filter((r) => !r.ok && r.kind === 'gap');
console.log(`\n${results.length - failed.length - gaps.length} passed, ${failed.length} failed, ${gaps.length} known gap(s) open`);
process.exit(failed.length ? 1 : 0);
