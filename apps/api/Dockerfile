# syntax=docker/dockerfile:1
#
# One image for both API and worker. Build from the REPO ROOT (npm workspaces share one lockfile):
#   docker build -f apps/api/Dockerfile -t pulse-api .
# Run:
#   API:    docker run ... pulse-api                      (default CMD: node dist/server.js)
#   Worker: docker run ... pulse-api node dist/worker.js
#
# Migrations are NOT run here: CI runs `prisma migrate deploy` once per release, before rollout,
# so two replicas never race to migrate and the runtime image doesn't need the Prisma CLI.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-slim AS base
WORKDIR /app
# Workspace manifests only. Copying these before the source keeps the npm ci layer cached
# until dependencies actually change. apps/web/package.json is needed for the lockfile to match.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

# ---- build: all deps (incl. typescript, prisma CLI), generate client, compile ----
FROM base AS build
# --ignore-scripts: postinstall would run `prisma generate` before the schema is copied in.
RUN npm ci -w @pulse/api --include-workspace-root=false --ignore-scripts
COPY apps/api apps/api
RUN npm run db:generate -w @pulse/api && npm run build -w @pulse/api

# ---- prod-deps: runtime dependencies only ----
FROM base AS prod-deps
# Size note: npm also installs the Prisma CLI here (an optional peer of @prisma/client, which npm
# installs anyway), ~250MB incl. Prisma Studio. Unused at runtime but harmless; pruning it by hand
# is fragile across Prisma upgrades, so it stays.
RUN npm ci -w @pulse/api --include-workspace-root=false --omit=dev --ignore-scripts

# ---- runtime ----
FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Whole /app: node_modules may be hoisted to the root or nested under apps/api.
COPY --from=prod-deps --chown=node:node /app ./
# dist includes the compiled Prisma client (src/generated -> dist/generated).
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist

# Git SHA from CI: tags Sentry events with the release that produced them.
ARG GIT_SHA=dev
ENV SENTRY_RELEASE=${GIT_SHA}

WORKDIR /app/apps/api
USER node
EXPOSE 4000
# exec form: node is PID 1 and receives SIGTERM directly, so graceful shutdown runs.
CMD ["node", "dist/server.js"]
