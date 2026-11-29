# Pulse — Emergency Blood Donor Matcher

Routes urgent blood requests from verified hospitals to nearby, compatible, eligible donors in real time. See [SPEC.md](SPEC.md) for scope and rules.

## Structure

```
apps/
  web/   Next.js (App Router) + TypeScript + Tailwind
  api/   Express + TypeScript (strict), Zod, pino, Vitest
docker-compose.yml   Postgres 16 + PostGIS, Redis 7
```

## Prerequisites

- Node.js >= 20, npm >= 10
- Docker

## Run locally

```bash
npm install                                   # installs all workspaces
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

docker compose up -d                          # Postgres :5434, Redis :6380
npm run db:migrate -w @pulse/api              # apply Prisma migrations (enables PostGIS)
npm run dev:api                               # http://localhost:4000/api/health
npm run dev:web                               # http://localhost:3001
```

Host ports 3001 (web), 5434 and 6380 are used (instead of 3000/5432/6379) to avoid clashing with other local databases.

## Commands

| Command | What it does |
|---|---|
| `docker compose up -d` / `down` | Start / stop Postgres + Redis |
| `npm run dev -w @pulse/api` | API with hot reload (tsx watch) |
| `npm run dev -w @pulse/web` | Next.js dev server |
| `npm test` | API tests (Vitest + Supertest). Needs `docker compose up -d`; uses a separate `pulse_test` DB, created + migrated automatically |
| `npm run lint` | ESLint, all workspaces |
| `npm run typecheck` | `tsc --noEmit`, all workspaces |
| `npm run build -w @pulse/api` | Compile API to `apps/api/dist` |
| `npm run db:migrate -w @pulse/api` | Create/apply migrations (dev) |
| `npm run db:generate -w @pulse/api` | Regenerate Prisma client (also runs on `npm install`) |
| `npm run db:studio -w @pulse/api` | Prisma Studio |

## API layout

```
apps/api/src/
  app.ts                 createApp() — middleware, routes, error handler (no listen; used by tests)
  server.ts              listen + graceful shutdown
  config/env.ts          Zod-validated environment (fails fast on bad config)
  config/rules.ts        business constants: compatibility, eligibility, radius ladder, buffer
  lib/logger.ts          pino
  lib/errors.ts          AppError for expected client-facing errors
  lib/prisma.ts          shared Prisma client (pg driver adapter)
  lib/geo.ts             setDonorLocation / setHospitalLocation (parameterized raw SQL)
  generated/prisma/      generated Prisma client (gitignored)
  middleware/errorHandler.ts   central error handler (Zod -> 400, AppError -> its status, else 500)
  routes/health.ts       GET /api/health
  modules/auth/          register/login/refresh/logout/me, JWT + httpOnly cookies
  middleware/auth.ts     requireAuth, requireRole(...roles)
```
