# Deploying the API with Docker

The API runs as a Docker container on one EC2 instance, next to a Redis
container. GitHub Actions builds the image, pushes it to Docker Hub, and tells
the server to swap containers.

```
 Browser ── www.chattrix.online (Vercel) ── /api rewrite ─┐
        └── wss://api.chattrix.online ────────────────────┤
                                                          ▼
 EC2 t3.micro ─────────────────────────────────────────────────────────
   nginx :443 (TLS, certbot) ──► 127.0.0.1:3000
                                     │
   ┌──────────── chattrix-net (compose bridge network) ───────────┐
   │   chattrix-backend  ──── redis://redis:6379 ───► chattrix-redis │
   │   (image from Docker Hub)                        (no host port) │
   └──────────────────────────────────────────────────────────────────┘
                                     │
                                     ▼
                              MongoDB Atlas
```

| Part | Where | In Docker? | Why |
|---|---|---|---|
| Frontend | Vercel | No | Free CDN, TLS and git deploys. |
| MongoDB | Atlas M0 | No | Too memory-hungry for a 1 GB box; Atlas does backups. |
| API | EC2 | Yes | Same image in CI and production; rollback is one tag. |
| Redis | EC2 | Yes | ~10 MB, sub-millisecond to the API. Pub/sub only, so no volume. |
| nginx + certbot | EC2 host | No | Already terminates TLS and renews certificates; nothing to gain by moving it. |

## How a deploy works

`.github/workflows/deploy-backend.yml`, on a push to `main` that touches
`backend/` or `deploy/`:

1. **ci**: the full test suite, plus the image is built and booted against
   throwaway Mongo and Redis.
2. **image**: builds `backend/Dockerfile` on GitHub's runner and pushes
   `<user>/chattrix-backend:<git sha>` and `:latest` to Docker Hub.
3. **deploy**: copies `deploy/docker-compose.yml` to `~/chattrix-app`, then over
   SSH: pulls the new image, starts it, and polls `/api/health` for 40 s.
   - Healthy: removes unused images and finishes.
   - Not healthy: prints the logs, starts the previous image again, and fails
     the run.

The server runs the sha tag, never `latest`, so you always know exactly which
commit is live: `cat ~/chattrix-app/.env`.

## Files on the server (`~/chattrix-app`)

| File | Made by | Contents |
|---|---|---|
| `docker-compose.yml` | Each deploy (copied from Git) | Services, ports, limits. Don't edit on the server; the next deploy overwrites it. |
| `backend.env` | You, once | Secrets. Same keys as `backend/.env.example`. Never committed. |
| `.env` | Each deploy | `BACKEND_IMAGE=...:<sha>`. Compose reads it to know which image to run. |

`NODE_ENV`, `PORT` and `REDIS_URL` are set in the compose file and win over
`backend.env`.

## One-time setup

### 1. Docker Hub

1. Create a **public** repository named `chattrix-backend`. Public is fine: the
   source is already public and the image holds no secrets (`.dockerignore`
   keeps `.env` out). It also means the server pulls without logging in.
2. Account settings → Personal access tokens → new token, scope **Read & Write**.

### 2. GitHub (repository → Settings → Secrets and variables → Actions)

| Kind | Name | Value |
|---|---|---|
| Variable | `DOCKERHUB_USERNAME` | Your Docker Hub user name |
| Secret | `DOCKERHUB_TOKEN` | The token from step 1 |

`EC2_HOST`, `EC2_USER` and `EC2_SSH_KEY` already exist and are reused.

### 3. EC2 server

```bash
# Docker Engine and the compose plugin (Ubuntu's own packages)
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker

# Let the deploy user run docker without sudo. Log out and back in after this.
sudo usermod -aG docker ubuntu

# Secrets: start from the pm2 app's .env, which already has every key.
mkdir -p ~/chattrix-app
cp ~/chattrix/backend/.env ~/chattrix-app/backend.env
chmod 600 ~/chattrix-app/backend.env
```

nginx keeps proxying to `127.0.0.1:3000`; no change is needed there.

### 4. First deploy

Run **Deploy backend to EC2** from the Actions tab (or merge to `main`). The
script stops the pm2 process, starts the containers, and only deletes the pm2
process once the container is healthy. If the container fails, pm2 is started
again, so the site never stays down.

After the first successful deploy, `~/chattrix` (the old git checkout) is no
longer used. Keep it until you are confident, then remove it.

## Everyday commands (on the server, in `~/chattrix-app`)

```bash
docker compose ps                       # both containers, health status
docker compose logs -f --tail 100 backend
docker stats --no-stream                # memory per container
docker compose restart backend
docker compose exec backend npm run set-role -- <email> admin
```

### Roll back by hand

```bash
cd ~/chattrix-app
echo "BACKEND_IMAGE=docker.io/<user>/chattrix-backend:<older sha>" > .env
docker compose pull backend && docker compose up -d
```

## Limits and next steps

- **Memory:** the API is capped at 450 MB and Redis at 100 MB on a ~900 MB box
  with 2 GB swap. `docker stats` shows real use.
- **One API container.** Running more (`--scale backend=N`) needs nginx to
  balance across them with sticky sessions, and `container_name` removed from
  the compose file. Redis already makes their sockets work together.
- **More than one machine:** a Redis container on one EC2 is not reachable
  from another. Move to a managed Redis (Upstash, ElastiCache), set
  `REDIS_URL` to its `rediss://` URL in the compose file, and delete the
  `redis` service. No code changes.
