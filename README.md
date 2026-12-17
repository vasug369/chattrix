# Chattrix

A social platform combining microblogging with real-time messaging, built with React 19 and Node.js/Express 5.

---

## Tech Stack

| Layer       | Technology |
|------------|------------|
| Frontend   | React 19, Vite 6, Tailwind CSS v4, React Router v7, Axios, Socket.io-client |
| Backend    | Node.js, Express 5, Mongoose 8, JWT, Socket.io (+ Redis adapter), Cloudinary, Nodemailer |
| Validation | Zod (every endpoint) |
| Testing    | Vitest + Supertest + mongodb-memory-server |
| Database   | MongoDB Atlas |
| Deployment | Frontend: Vercel (`www.chattrix.online`) · Backend: Docker image on Docker Hub, run with Docker Compose (API + Redis) on AWS EC2 behind nginx (`api.chattrix.online`). See [deploy/README.md](./deploy/README.md) |

---

## Project Structure

```
chattrix/
├── backend/
│   ├── src/
│   │   ├── server.js         # Entry point — the only file that binds a port
│   │   ├── app.js            # Express app, middleware chain, route mounting
│   │   ├── config/           # env (validated), DB, Cloudinary, Nodemailer
│   │   ├── models/           # Mongoose schemas
│   │   ├── controllers/      # HTTP layer: read request, send response
│   │   ├── services/         # Business logic; returns values, throws AppError
│   │   ├── middlewares/      # auth, validate, errorHandler, rateLimiters
│   │   ├── validation/       # Zod schemas per resource
│   │   ├── realtime/         # Socket.io registry (decoupled from server.js)
│   │   ├── routes/           # Route definitions
│   │   └── utils/            # AppError, asyncHandler, otp, sanitize
│   ├── tests/                # Integration suites
│   ├── Dockerfile            # Production image
│   ├── .env.example
│   └── package.json
├── deploy/                   # Production compose file + deploy runbook
├── frontend/
│   ├── src/
│   │   ├── App.jsx           # Router + providers
│   │   ├── index.css         # "Aurora Glass" design system
│   │   ├── lib/api.js        # The single axios instance
│   │   ├── context/          # AuthContext, SocketContext
│   │   └── components/
│   │       └── ui/           # Glass primitives, Aurora background
│   ├── .env.example
│   └── package.json
├── .github/                  # Deploy workflow, PR and issue templates
├── CLAUDE.md                 # Rules for AI-assisted work
├── CONTRIBUTING.md           # Setup, workflow, code rules
└── SECURITY.md               # Vulnerability reporting
```

---

## Quick Start

### Prerequisites
- Node.js 20.19+
- MongoDB (Atlas cluster or local `mongod`)
- Cloudinary account (optional — uploads are disabled without it, everything else works)

### Backend

```bash
cd backend
cp .env.example .env
# Fill in JWT_SECRET and JWT_REFRESH_SECRET at minimum:
#   openssl rand -hex 32
npm install
npm run dev        # nodemon, port 3000
```

The server validates its configuration at boot and refuses to start with a
precise error if anything is missing, rather than failing later with an
opaque 500.

### Local database and demo data

Local development uses one persistent database, `chattrix_local`, on a local
MongoDB. Fill it with demo users, follows, posts, comments, messages and a
blocked pair:

```bash
cd backend
npm run seed       # MONGO_URI defaults to mongodb://127.0.0.1:27017/chattrix_local
```

- **Add-only and idempotent:** it creates what is missing and never deletes or
  overwrites data, so it is safe to re-run.
- **Local only:** it reads `MONGO_URI` from the shell, never from `.env`, and
  refuses any host other than localhost.
- **Demo logins** are written to `local-dev/accounts.txt` (git-ignored).

Run the API against it, overriding production values that may be in `.env`:

```bash
MONGO_URI=mongodb://127.0.0.1:27017/chattrix_local COOKIE_DOMAIN= \
CORS_ORIGINS=http://localhost:5173 MAIL_PROVIDER=disabled npm run dev
```

### Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev        # Vite, port 5173
```

### Tests

```bash
cd backend
npm test           # integration suite, ~10s
npm run test:watch
npm run test:coverage
npm run legal:check  # are the Terms/Privacy versions backed by published text?

cd ../frontend
npm test           # component tests (Vitest + Testing Library, jsdom)
```

Tests run against a real MongoDB started in-process by `mongodb-memory-server`.
If the machine already has a `mongod`, it is reused (see `tests/globalSetup.js`)
rather than downloading one; override with `MONGOMS_SYSTEM_BINARY`.

The cross-server Socket.io tests need Redis and are skipped without it:

```bash
docker compose up -d redis
TEST_REDIS_URL=redis://127.0.0.1:6379 npm test
```

---

## Architecture Notes

**Services return, controllers respond.** Services never touch `res`; they
return values or throw an `AppError` carrying an HTTP status. A single
`errorHandler` turns anything thrown into a response, so no handler echoes raw
Mongoose messages back to clients.

**Validation is a boundary, not a suggestion.** Every route runs its payload
through a Zod schema that *replaces* `req.body` / `req.params` with the parsed
result, so downstream code only ever sees coerced, trimmed, whitelisted data.
Query strings land on `req.validatedQuery` (Express 5 makes `req.query`
read-only). Profile updates use `.strict()`, so unknown fields are rejected
outright rather than silently reaching a Mongoose update.

**Sockets are decoupled from the HTTP server.** Handlers import
`realtime/socket.js`, never `server.js`. Importing a route therefore does not
start a listener or open a database connection, which is what makes the app
testable with Supertest.

**Several API processes act as one Socket.io server when `REDIS_URL` is set.**
The Redis adapter publishes every room emit, so a message sent through one
process reaches a socket held by another. Without `REDIS_URL` socket state
stays in memory, which is correct only for a single process. Presence still
uses a per-process map; see Operational Notes.

**Sessions are revocable at two granularities.** A `tokenVersion` on the user
kills every session at once — the right hammer for a password reset. Each login
also writes a `Session` row and stamps its `jti` into both tokens, so a single
device can be signed out without disturbing the others. The cost is one indexed
lookup per request; `lastSeenAt` is only written when it is more than a minute
stale, so reads do not silently become writes.

**The socket handshake is authenticated.** Identity comes from the session
cookie the browser already sends with the handshake, verified in
`realtime/socketAuth.js`. It previously came from `handshake.query.userId`,
which the client controls — so anyone could connect as anyone and receive their
notifications and direct messages.

**Cross-site request forgery is blocked twice.** Session cookies are
`SameSite=Lax`, so another site's page cannot make the browser send them. And
`middlewares/originCheck.js` refuses any POST, PUT, PATCH or DELETE whose
`Origin` header is not in `CORS_ORIGINS`. Requests with no `Origin` (curl,
tests, server-to-server) carry no browser cookies and pass.

**Writing needs a verified email.** Creating a post, commenting and sending a
message return `403` until the account's email is verified. Reading works
without it. It is `403`, not `401`, because the session is valid and the client
must not sign the user out.

**Secrets come from the environment only.** No credential has a hardcoded
fallback. Where a service is unconfigured (mail, Cloudinary) the app degrades
loudly and predictably instead of pointing at somebody else's account.

---

## API

Everything except `/auth/*` and `/api/health` requires a session cookie.

### Versions

| Base path | Version | What it is |
|---|---|---|
| `/api/v1/...` | v1 | Every contract existing clients rely on |
| `/api/...` | v1 | Unversioned alias of v1, kept so live clients never break |
| `/api/v2/...` | v2 | Phase 2 (launch readiness): v1 plus the routes below |

- Every response carries `API-Version: 1` or `API-Version: 2` (exposed to browsers over CORS).
- **v2 inherits v1.** Routes declared in `routes/v2/` take precedence; everything else falls through to the shared v1 router. A v2 path that matches nothing is `404` in v2.
- **One set of services.** Versions differ only in the HTTP contract (paths, request and response shapes). Controllers and services are shared, so no business logic is duplicated per version.
- **v1 changes are additive only.** A change that would break a v1 client (a new required field, a renamed or removed field, a changed meaning) goes in v2.
- **Same auth, envelope and errors on both.** One session cookie works on every version; responses keep `{ success, data }` and the shared error handler.
- **Socket events are not versioned by path.** Event payloads only gain fields. A breaking payload change ships as a new event name, and the old one keeps being emitted until no client listens for it.
- **Deprecation.** Before a version is retired, its responses gain `Deprecation` and `Sunset` headers, and the frontend moves off it first. Nothing is deprecated today.

The frontend stays on the unversioned path and opts into v2 per call: `api.get('/me/export', V2)` (`src/lib/api.js`).

### v2 only
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/v2/me/export` | Download your own data as JSON: account, follows, blocks, posts, comments and messages you sent. Never other people's messages or comments, never secrets. Free; open to unverified accounts; 5 per hour |

### Auth
| Method | Path | Purpose |
|--------|------|---------|
| POST | `/auth/register` | Create an account; sends a verification code |
| POST | `/auth/login` | Sets httpOnly access + refresh cookies |
| POST | `/auth/google` | Sign in/up with a Google ID token; same cookies as login |
| POST | `/auth/logout` | Clears both cookies |
| GET  | `/legal` | Public: minimum age, published Terms/Privacy versions, whether sign-ups are open |
| GET  | `/auth/validate` | Session probe |
| POST | `/auth/refresh` | Rotate tokens |
| POST | `/auth/send-verify-otp` | (Re)issue an email verification code |
| POST | `/auth/verify-email` | Redeem a verification code |
| POST | `/auth/forgot-password` | Issue a password-reset code |
| POST | `/auth/reset-password` | Redeem it; revokes all existing sessions |
| GET  | `/auth/sessions` | List active devices, flagging the current one |
| DELETE | `/auth/sessions/:id` | Sign out one device |
| DELETE | `/auth/sessions` | Sign out every *other* device |

#### Sign-up consent (18+)

New accounts must send `ageConfirmed: true` plus the current `termsVersion`
and `privacyVersion` (from `GET /legal`). The server stores them on the user
(`consent`) with timestamps, and includes them in the data export. Google
sign-in sends the same fields as `consent` the first time it creates an
account; existing accounts never need them.

The documents themselves live in `backend/legal/` (`terms.md`,
`privacy.md`, see its README) and are served at `GET /legal/:doc` for the
Terms and Privacy pages. A document counts as published only if its file
exists, says `status: published`, has no unfilled `{{PLACEHOLDER}}`, and its
`version:` equals `TERMS_VERSION` / `PRIVACY_VERSION`. Until both are
published, registration returns `403` with `details.code:
REGISTRATION_CLOSED` and the sign-up form shows a closed state; existing
users sign in as usual. The server logs what's still missing at start-up,
and `npm run legal:check` fails a deploy whose configured version has no
matching published document. Missing age confirmation is
`422` (or `400 CONSENT_REQUIRED` for Google); a stale version is
`409 CONSENT_OUTDATED`.

#### Google sign-in

Optional. Unset `GOOGLE_CLIENT_ID` and the endpoint returns 403 while the
frontend strips the button from the build entirely — nothing half-configured
ever reaches a user.

The frontend uses Google Identity Services, which yields a signed **ID token**.
The server verifies it and issues its own session; Google is asked only "is
this really this person?" and never becomes the thing keeping them logged in.
This is not the authorization-code flow — that needs a client *secret* and a
redirect round-trip to arrive at the same place, and we need no offline access
to any Google API.

Three rules the implementation depends on:

- **Audience is pinned** to our client ID. Without that, a valid Google token
  minted for *any other site* would be accepted here.
- **Accounts match on `sub`**, Google's stable subject claim, not on email — an
  address can change, and matching on it would orphan the account when it does.
- **Unverified Google emails are refused.** Anyone can list an address they do
  not own on a profile; linking on it would hand over the matching local
  account.

Signing up with a password and later using Google links the two on the same
verified address rather than creating a duplicate. A Google-only account has no
password stored, and password login for it fails with the same generic message
as any other bad credential.

To set it up: create an OAuth client ID (Web application) at
<https://console.cloud.google.com/apis/credentials>, add your site to
**Authorised JavaScript origins**, then set `GOOGLE_CLIENT_ID` on the backend
and `VITE_GOOGLE_CLIENT_ID` on the frontend to that same value.

### Posts
`POST /post/create` · `GET /post` · `GET /post/feed` · `GET /post/search?q=`
· `GET /post/currentUser` · `GET /post/getUserPosts/:userId` · `GET /post/:id`
· `PUT /post/update/:id` · `PUT /post/:postId/like` · `POST /post/:postId/comment`
· `DELETE /post/:id`
· `PUT /post/:postId/comments/:commentId/like` · `GET /post/:postId/likes`
· `GET /post/:postId/comments/:commentId/likes`

`POST /post/:postId/comment` takes `{ content, parentId? }`. `parentId` makes
it a reply; threads are one level deep, so replying to a reply joins the same
thread. The `likes` lists return `{ _id, name, pic }` and leave out blocked
accounts and accounts pending deletion.

Edit requires ownership; delete requires ownership or moderating the post's
community. `title` is optional. `community` (optional, on create) posts inside
a community the author has joined. All list endpoints are paginated
(`?page=&limit=`, limit capped at 50), and none of them return posts from
private communities the viewer isn't in.

### Communities
`GET /communities?q=` · `GET /communities/mine` · `POST /communities`
· `GET /communities/:slug` · `PATCH /communities/:slug` · `DELETE /communities/:slug`
· `GET /communities/:slug/posts` · `POST /communities/:slug/join` · `POST /communities/:slug/leave`
· `GET /communities/:slug/members` · `DELETE /communities/:slug/members/:userId`
· `PATCH /communities/:slug/members/:userId/role` · `GET /communities/:slug/requests`
· `POST /communities/:slug/requests/:userId` (`{ approve }`)

| | Public | Private |
|---|---|---|
| Found in search, name and description | Everyone | Everyone |
| Posts and member list | Everyone signed in | Members only (a post by id is `404`) |
| Joining | Instant, or approval if the owner chose it | Always approval |

Roles: **owner** (one; settings, roles, delete, hand over), **moderator**
(approve requests, remove members and posts), **member** (read, post). Only
members post. Members' feeds include posts from communities they've joined.
Creating a community needs a verified email.

### Users
`GET /user/me` · `PATCH /user/me` · `DELETE /user/me` · `POST /user/me/deletion/code`
· `POST /user/me/deletion/cancel` · `GET /user/getAllUsers`
· `GET /user/search?q=` · `GET /user/:id` · `GET /user/is-following/:id`
· `PUT /user/:id/follow` · `PUT /user/:id/unfollow`
· `POST /user/me/avatar` · `DELETE /user/me/avatar`
· `PUT /user/:id/block` · `PUT /user/:id/unblock` · `GET /user/me/blocked`

People search (`/user/search`) matches **display names only**, never email
addresses. User objects returned about other people carry `followerCount`,
`followingCount` and `isFollowing`, never follower or following lists or
email addresses.

#### Account deletion

`DELETE /user/me` needs re-authentication: `{ password }`, or for accounts
that sign in with Google only, `{ code }` from `POST /user/me/deletion/code`
(emailed). A wrong credential is `403` (not `401`, which the client treats as
signed out). `GET /user/me` reports which method applies (`deletionMethod`).

1. **Immediately:** every session is revoked and the account is hidden like a
   block from everyone (search, feeds, profiles, messages, communities).
2. **30-day grace period:** signing in only allows `GET /user/me`,
   `POST /user/me/deletion/cancel`, the v2 data export and sign-out; anything
   else is `403 ACCOUNT_PENDING_DELETION`.
3. **Erasure:** an hourly job (`purgeDueAccounts`) permanently deletes the
   account, avatar and post images, posts, comments, likes, follows, blocks,
   messages, conversations, notifications, sessions, reports they filed and
   community memberships. Communities they owned pass to the longest-serving
   moderator, else member, or are deleted if empty. Reports *about* them and
   moderators' audit records are kept.

#### Blocking

Blocking is symmetric in effect: once either person blocks the other, the
server stops them reaching each other everywhere, and only the blocker can undo
it. Enforcement lives in `services/blockService.js` and is checked on every
path, never left to the UI:

| Area | What the blocked pair gets |
|---|---|
| Profile | The blocked person gets `404`; the blocker sees `isBlocked: true` and can unblock |
| Posts | Each other's posts and comments disappear from feed, lists, search and a user's posts; a post by id is `404` |
| Likes, comments | `404`, as if the post did not exist |
| Follows | Removed both ways on block; new follows are `403` |
| Messages | Sending is `403`; the conversation leaves both inboxes; typing signals are not relayed |
| Notifications | None are created between the two; existing ones are deleted on block |

Who you block is never sent to clients, and the blocked person is not told.
Unblocking restores the follows the block removed, as they were at block time
(unless the other person has blocked you meanwhile).

#### Profile photos

Uploaded as `multipart/form-data` (field `pic`) to `POST /user/me/avatar`, and
stored in **Cloudinary**, never on the API server. The server's disk is not
durable storage: a rebuilt or replaced instance would take every avatar with it.

JPEG/PNG/WebP, 5MB max, cropped to a 512×512 square on upload — an avatar sits
beside every post and comment, so shipping a 4MB phone photo to be scaled down
by the browser wastes bandwidth on every screen it appears on.

Cloudinary's public id is stored alongside the URL so replacing a photo deletes
the previous file; without it each change would orphan an image against a
finite free quota. Pictures that came from Google sign-in have no public id
recorded and are never deleted — that file is not ours.

`PATCH /user/me` no longer accepts `pic`. It used to take a free-text URL,
which let an avatar point at any host, whose contents could be changed
afterwards.

### Messages & Notifications
`GET /messages/users` · `GET /messages/:id` · `POST /messages/send/:id`

`POST /messages/send/:id` takes `{ message, replyToPostId? }`. `replyToPostId` (optional) must be one of the recipient's posts; the message then carries `replyTo: { post, title }` ("Reply privately" from a post). Unknown body fields are rejected.

`GET /notifications` · `GET /notifications/unread-count`
· `PATCH /notifications/:id/read` · `PATCH /notifications/read-all`

### Reports
`POST /reports` with `{ targetType, targetId, postId?, reason, details?, alsoBlock? }`

- `targetType`: `post`, `comment` (needs `postId`), `message`, or `user`.
- `reason`: `spam`, `harassment`, `hate`, `nudity`, `self_harm`, `other`.
- You can report only what you can see, never your own content. Only the
  recipient can report a message.
- One open report per person per item (`409` on a repeat).
- The text is captured at report time, so the evidence survives an edit or a
  delete. Reported messages are the only messages a moderator ever sees.
- Open to unverified accounts: anyone signed in must be able to report abuse.

### Admin (moderation)
Admin-only, with the role checked on the server for every request (`403` for
everyone else). Every action is written to an append-only audit log.

| Method | Path | Purpose |
|--------|------|---------|
| GET  | `/admin/reports?status=open` | Reports grouped by item, busiest then oldest |
| GET  | `/admin/reports/:id` | Item snapshot, every report on it, the author's history |
| POST | `/admin/reports/:id/resolve` | `{ action: remove \| dismiss, note }`; closes every open report on the item |
| GET  | `/admin/users?q=&status=` | Accounts with open-report counts |
| POST | `/admin/users/:id/suspend` | `{ days: 1 \| 7 \| 30 \| null, reason }`; `null` is a permanent ban |
| POST | `/admin/users/:id/unsuspend` | Lift a suspension |
| GET  | `/admin/audit` | The audit log, newest first |

Suspension signs the account out everywhere (`tokenVersion` plus every session
revoked, sockets closed). Sign-in is refused with the end date and reason, but
only after a correct password, so it never confirms an account to a guesser.
Admins can't be suspended.

There is no API for granting admin, so a compromised account can't promote
itself. Use the script, with the database given explicitly:

```bash
cd backend
MONGO_URI=<connection string> npm run set-role -- you@example.com admin
```

### Socket events
Server emits `getOnlineUsers`, `newMessage`, `messagesRead`,
`notification:new`, `notification:count`, `typing`, `stopTyping`.
Client emits `typing`, `stopTyping`.

Connections are rejected at the handshake unless they carry a cookie naming a
live session, so a remotely signed-out device loses its socket as well as its
HTTP access.

---

## Design System

The frontend uses a glassmorphism system defined entirely in `src/index.css`,
built from three layers:

1. **Canvas** — a deep violet-black base
2. **Aurora** — four large, heavily blurred colour blobs drifting on 24–34s cycles
3. **Glass** — translucent panels with a gradient fill, a 1px specular top edge, and `backdrop-filter`

Glass only reads as glass when something colourful and uneven sits behind it,
which is why the aurora layer exists and why panels use gradient fills rather
than flat greys. The aurora renders once in the app shell, so navigating does
not restart its animation.

Utilities: `.glass`, `.glass-strong`, `.glass-panel`, `.glass-hover`,
`.glass-ring`, `.gl-btn`, `.gl-input`, `.gl-skeleton`, `.gl-gradient-text`.
Components in `src/components/ui/Glass.jsx` wrap these.

Both `prefers-reduced-motion` (stops the drift) and a
`@supports not (backdrop-filter)` fallback (opaque panels) are handled.

---

## Available Scripts

### Backend
| Command | Description |
|---------|-------------|
| `npm run dev` | nodemon, auto-reload |
| `npm start` | Production start |
| `npm test` | Run the test suite |
| `npm run test:watch` | Watch mode |
| `npm run test:coverage` | Coverage report |
| `node scripts/two-instance-check.js` | Live check of two local API processes sharing Redis (see the file header) |

### Frontend
| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server (port 5173) |
| `npm run build` | Production build |
| `npm run preview` | Preview the build |
| `npm run lint` | ESLint |

---

## Operational Notes

- **Rotate the leaked credentials.** Cloudinary keys and Mailtrap credentials
  were previously hardcoded in `src/config/*.js` and are in the git history.
  They have been moved to `.env`, but anything committed must be treated as
  compromised and rotated at the provider.
- **`JWT_SECRET` must be at least 16 characters.** Boot validation enforces
  this. Rotating it invalidates all existing sessions, which is expected.
- **`frontend/.env.local` overrides `frontend/.env` in Vite.** If `.env.local`
  points at the production API, `npm run dev` talks to production.
- **Production config lives in `frontend/.env.production`, which is committed.**
  `.env` and `.env.local` are gitignored, so a Vercel build never sees them and
  falls back to the localhost default in `src/lib/api.js` — which once shipped a
  bundle asking every visitor's own machine for the API. Vite loads
  `.env.[mode]` only in that mode and it outranks `.env.local`, so this affects
  `npm run build` and leaves `npm run dev` alone.
- **Two mail providers are supported, both over HTTPS.** Resend can only
  deliver to the account owner until a domain is verified; Brevo verifies a
  single sender address instead, so it reaches any recipient without owning a
  domain. `MAIL_PROVIDER` forces a choice when both are configured.
- **Mail goes through an HTTPS API, not SMTP.** Managed hosts often
  filter outbound SMTP ports; that presents as an ~8s connection timeout rather
  than an auth error, and previously added that delay to every registration.
  Until a domain is verified at resend.com/domains, Resend accepts only
  `onboarding@resend.dev` as the sender and delivers only to the Resend account
  owner's address. The startup log states which provider is live.
- **Mail is queued, never awaited.** `queueMail()` hands off without blocking,
  so a dead provider cannot slow a signup. Registration went from 9.6s to 0.2s.
- **`CORS_ORIGINS` entries must be bare origins** — `scheme://host[:port]`, no
  trailing slash, no quotes, no path. A malformed entry matches nothing and
  fails silently: the request returns 200 with no CORS header and the browser
  blocks it client-side. The startup log prints the parsed list so this is
  visible in the deploy log.
- **`CORS_ORIGINS` also gates every write.** The origin check refuses a POST,
  PUT, PATCH or DELETE from a browser origin missing from the list with `403`.
  Production must list the frontend's exact origin
  (`https://www.chattrix.online`, plus `https://chattrix.online` if it serves
  the app), or posting, liking and messaging stop working.
- **Run more than one API process only with `REDIS_URL` set on all of them.**
  The boot log prints `Realtime: Redis adapter` or `Realtime: single instance`
  for each process. Mixed modes lose live messages between users on different
  processes, with no error anywhere.
- **Redis down does not take the API down.** HTTP keeps working and messages
  are still saved. Live events reach only sockets on the same process until
  Redis returns; the clients reconnect and re-subscribe on their own.
- **More than one process needs sticky sessions or WebSocket-only clients.**
  Socket.io's long-polling fallback sends several HTTP requests per session,
  and all of them must reach the same process. Use `ip_hash` (or a cookie) in
  the nginx upstream, or restrict the client to `transports: ['websocket']`.
- **Presence is still per process.** With several processes, the online list
  shows only users on the same process, and a user can be reported offline
  while still connected elsewhere. Signing a device out works across processes:
  each socket joins a `session:<jti>` room, and the revoke is a room operation
  the adapter forwards.

---

## Documentation

| Document | Purpose |
|----------|---------|
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Setup, workflow, code rules, PR checklist |
| [SECURITY.md](./SECURITY.md) | Reporting vulnerabilities, security design |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | Community standards |
| [CLAUDE.md](./CLAUDE.md) | Rules for AI-assisted work in this repo |
| [frontend/README.md](./frontend/README.md) | Frontend layout and environment |
| [deploy/README.md](./deploy/README.md) | How the API is built, shipped and run in production |
