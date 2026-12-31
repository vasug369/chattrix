# Chattrix API image.
#
#   docker build -t chattrix-backend ./backend
#
# Production builds this in GitHub Actions and pushes it to Docker Hub; the
# EC2 server only pulls and runs it (deploy/docker-compose.yml).

# Same major version as CI and the old pm2 server, so tests prove what ships.
# Alpine keeps the image small (no native modules here, so musl is fine).
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first: this layer is cached until the lockfile changes, so a
# code-only change rebuilds in seconds. --omit=dev leaves out vitest,
# mongodb-memory-server and friends.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# scripts/ is included for one-off admin jobs such as
#   docker compose exec backend npm run set-role -- <email> admin
COPY src ./src
COPY scripts ./scripts
# The Terms and Privacy text the app serves and checks before opening sign-ups.
COPY legal ./legal

# Never run as root inside the container. The official image ships a `node`
# user for exactly this.
USER node

EXPOSE 3000

# Docker marks the container unhealthy if the API stops answering. busybox
# wget is already in the image, so this costs nothing extra.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" > /dev/null || exit 1

# node directly, not `npm start`: npm does not forward SIGTERM, so the
# graceful shutdown in server.js would never run on `docker stop`.
CMD ["node", "src/server.js"]
