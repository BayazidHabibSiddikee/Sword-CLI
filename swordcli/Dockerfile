# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:26.14.0-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app

# better-sqlite3 may need node-gyp when a prebuilt binary is unavailable.
# Keep the compiler toolchain out of the production image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci

FROM deps AS development
WORKDIR /app
COPY . .
ENV NODE_ENV=development
ENV HOST=0.0.0.0
ENV PORT=3553
RUN mkdir -p /app/server/data /app/data/library \
  && chown -R node:node /app/server/data /app/data
USER node:node
EXPOSE 3553 3366
CMD ["npm", "run", "dev:lan"]

FROM deps AS build
WORKDIR /app
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app

RUN apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3553

COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/shared ./shared
COPY --from=build --chown=node:node /app/server/package.json ./server/package.json
COPY --from=build --chown=node:node /app/server/dist ./server/dist
COPY --from=build --chown=node:node /app/client/package.json ./client/package.json
COPY --from=build --chown=node:node /app/client/dist ./client/dist

RUN mkdir -p /app/data/library /app/server/data \
  && chown -R node:node /app/data /app/server/data

USER node:node
EXPOSE 3553
VOLUME ["/app/server/data", "/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3553/api/ping').then((res) => { if (!res.ok) process.exit(1); }).catch(() => process.exit(1));"

CMD ["node", "server/dist/index.js"]
