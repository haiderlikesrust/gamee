# One file for all programs. The last stage is the web server. The worker and the test programs are made with "--target worker",
# because only they need a browser. How to run them on a server: docs/SERVER.md.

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

# Two processor cores at most, so that other sites on the same server do not notice. The second line packs scripts and engines
# as small as they get. That takes a minute, far too long while somebody waits for them.
FROM engine AS site
RUN --mount=type=cache,target=/app/.next/cache,sharing=locked taskset -c 0,1 npx next build
RUN taskset -c 0,1 node --import tsx web/pack.ts

# ---- Running -----------------------------------------------------------------

# tini is the first process: it passes signals on and clears away processes that a browser leaves behind.
# Whoever mounts an empty volume at one of the three folders gets it with the rights that are set here.
FROM base AS run
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/* \
 && install -d -o node -g node -m 700 /data /backups /keys /rooms-key /testers-key
# A folder of its own inside the volume. What lies beside it is from the time of play money (until 2026-12-26), and coins of
# two chains must never meet in one database.
ENV NODE_ENV=production DATA_DIR=/data/mainnet BACKUP_DIR=/backups/mainnet KEEPER_KEYPAIR_PATH=/keys/keeper.json
COPY --from=packages-run /app/node_modules ./node_modules
ENTRYPOINT ["tini", "--"]

# The worker, every "npm run" command of the owner, and the test programs, which only get another command. The browser comes
# before our own files, so that it is only fetched again when a package changes.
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
COPY tester ./tester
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

# The front of the site and the programs behind it, see web/index.ts.
FROM run AS web
COPY package.json next.config.ts tsconfig.json ./
COPY web ./web
COPY src/lib/address.ts src/lib/share.ts src/lib/clock.ts src/lib/site-pass.ts ./src/lib/
COPY --from=engine /app/public ./public
COPY games ./games
COPY deploy ./deploy
COPY --from=site --chown=node:node /app/.next ./.next
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=5s --start-period=90s --retries=6 CMD ["node", "deploy/healthcheck.mjs"]
CMD ["node", "--import", "tsx", "web/index.ts"]
