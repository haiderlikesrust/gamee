# One file for both programs. The last stage is the web server. The worker is made with "--target worker", because only
# it needs a browser. How to run both on a server: docs/SERVER.md.

# With the second number, so that web and worker get the same Node, and a new one only when somebody changes this line.
FROM node:26.13-trixie-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
WORKDIR /app

# ---- Building ----------------------------------------------------------------

FROM base AS packages
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# What the programs need while they run. The folders that are deleted belong to a phone app kit that a wallet library brings along.
FROM base AS packages-run
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev \
 && rm -rf node_modules/react-native node_modules/@react-native node_modules/hermes-compiler node_modules/react-devtools-core

FROM packages AS engine
COPY . .
RUN npm run engine

# Two processor cores at most, so that other sites on the same server do not notice.
FROM engine AS site
RUN --mount=type=cache,target=/app/.next/cache,sharing=locked taskset -c 0,1 npx next build

# ---- Running -----------------------------------------------------------------

# tini is the first process: it passes signals on and clears away processes that a browser leaves behind.
# Whoever mounts an empty volume at one of the three folders gets it with the rights that are set here.
FROM base AS run
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/* \
 && install -d -o node -g node -m 700 /data /backups /keys /rooms-key
ENV NODE_ENV=production DATA_DIR=/data BACKUP_DIR=/backups KEEPER_KEYPAIR_PATH=/keys/keeper.json
COPY --from=packages-run /app/node_modules ./node_modules
ENTRYPOINT ["tini", "--"]

# The worker, and every "npm run" command of the owner. The browser comes before our own files, so that it is only
# fetched again when a package changes.
FROM run AS worker
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN node node_modules/playwright-core/cli.js install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY package.json tsconfig.json ./
COPY --from=engine /app/public ./public
# The engine with the test player. Only the worker gets it, never the web server.
COPY --from=engine /app/engine-test ./engine-test
COPY games ./games
COPY src ./src
COPY rooms ./rooms
COPY scripts ./scripts
COPY worker ./worker
COPY deploy ./deploy
USER node
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 CMD ["node", "deploy/worker-health.mjs"]
CMD ["node", "--import", "tsx", "worker/index.ts"]

# The matches of players with each other. It knows no wallet and gets no data, only the key for its own door.
FROM run AS rooms

ENV ROOMS_KEY_FILE=/rooms-key/key ROOMS_PORT=0.0.0.0:3400
COPY package.json tsconfig.json ./
COPY rooms ./rooms
COPY src/lib ./src/lib
COPY deploy ./deploy
USER node
EXPOSE 3400
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=3 CMD ["node", "deploy/rooms-health.mjs"]
CMD ["node", "--import", "tsx", "rooms/index.ts"]

# The proxy keeps connections for 90 seconds. Ours stay a little longer, so that it never writes into one that has just closed.
FROM run AS web
COPY package.json next.config.ts tsconfig.json ./
COPY --from=engine /app/public ./public
COPY games ./games
COPY deploy ./deploy
COPY --from=site --chown=node:node /app/.next ./.next
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=5s --start-period=90s --retries=6 CMD ["node", "deploy/healthcheck.mjs"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000", "--keepAliveTimeout", "95000"]
