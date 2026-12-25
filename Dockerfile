# syntax=docker/dockerfile:1.7
# The web image serves one of two outputs. `export` (the default) is what production serves: the
# Expo web export built, stamped and checked by scripts/build-web-release.mjs. `vite` is the
# retired interface, kept until it is removed. The Mac Mini passes an export it built itself, and
# CI builds the image from the exact export browser acceptance tested, both by overriding the
# `web-export` stage: `docker buildx build --target web --build-context web-export=<dir> .`
ARG WEB_OUTPUT=export

FROM node:22.18.0-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.1.2 --activate
WORKDIR /workspace

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm applies patchedDependencies (pnpm-workspace.yaml) during install.
COPY patches ./patches
COPY apps/api/package.json apps/api/package.json
COPY apps/mcp/package.json apps/mcp/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/client-features/package.json packages/client-features/package.json
COPY packages/connectors/package.json packages/connectors/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
COPY packages/domain/package.json packages/domain/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
ARG VITE_API_BASE_URL=http://localhost:8787
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN pnpm --filter @personal-os/api build \
 && pnpm --filter @personal-os/mcp build \
 && pnpm --filter @personal-os/web build \
 && pnpm --filter @personal-os/api deploy --prod --legacy /output/api \
 && pnpm --filter @personal-os/mcp deploy --prod --legacy /output/mcp

FROM node:22.18.0-alpine3.22 AS runtime
RUN apk upgrade --no-cache

FROM runtime AS api
ENV NODE_ENV=production
ENV MIGRATIONS_DIR=/app/migrations
WORKDIR /app
COPY --from=build --chown=node:node /output/api ./
COPY --from=build --chown=node:node /workspace/packages/database/migrations ./migrations
USER node
EXPOSE 8787
CMD ["node", "dist/main.js"]

FROM runtime AS mcp
ENV NODE_ENV=production
ENV HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /output/mcp ./
USER node
EXPOSE 8788
CMD ["node", "dist/http.js"]

FROM dependencies AS web-export-build
COPY . .
# The build context carries no Git metadata: the builder passes the source revision. A
# production build requires a full SHA; only a non-production target may pass `local`.
ARG PERSONAL_OS_RELEASE_SHA
ARG PERSONAL_OS_RELEASE_TARGET=production
ARG VITE_API_BASE_URL=http://localhost:8787
ARG PERSONAL_OS_APP_URL=https://nohmi.coopersully.me
# Metro's web graph needs more than Node's default heap.
RUN NODE_OPTIONS=--max-old-space-size=6144 \
    EXPO_PUBLIC_API_BASE_URL="$VITE_API_BASE_URL" \
    EXPO_PUBLIC_API_URL="$VITE_API_BASE_URL" \
    EXPO_PUBLIC_APP_URL="$PERSONAL_OS_APP_URL" \
    PERSONAL_OS_RELEASE_SHA="$PERSONAL_OS_RELEASE_SHA" \
    node scripts/build-web-release.mjs --target "$PERSONAL_OS_RELEASE_TARGET" \
      --output /output/web --max-workers 2

FROM scratch AS web-export
COPY --from=web-export-build /output/web /

FROM scratch AS web-vite
COPY --from=build /workspace/apps/web/dist /

FROM web-${WEB_OUTPUT} AS web-output

FROM nginxinc/nginx-unprivileged:1.29-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-output / /usr/share/nginx/html
EXPOSE 8080
