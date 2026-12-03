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

## Testing locally

Two dev-only helpers for running the alert flow end to end with the same demo donor, over and over. Both are disabled when `NODE_ENV=production`.

**Shorter alert cooldown.** A donor is alerted at most once every 6 hours (`ELIGIBILITY.ALERT_COOLDOWN_MINUTES` in `apps/api/src/config/rules.ts`). To test repeatedly, override it in `apps/api/.env`, then restart the API and the worker (both read it at startup and log a warning while it's active):

```bash
ALERT_COOLDOWN_MINUTES=1    # 0 = no cooldown; empty/unset = 360
```

It's ignored when `NODE_ENV=production`, and the test suite always uses the real value.

**Reset a donor.** This puts a donor back to "never alerted, never donated, available":

```bash
npm run dev:reset-donor -- donor001@pulse.demo
```

It:
- clears `lastAlertedAt` and `lastDonationAt`
- deletes their `Donation` rows
- sets `isAvailable = true`
- cancels their open (NOTIFIED / ACCEPTED) responses

The cancellations lock each request row like every other response change, so acceptance counts stay correct. If Redis is up, open hospital and donor screens update live.

ARRIVED responses can't be cancelled. Finish them as DONATED or NO_SHOW in the hospital console. A cancelled acceptance does not restart radius expansion on that request; raise a new request to test again.

Typical loop: reset `donor001`, raise an O+ request from `staff.ambala@pulse.demo`, accept it as the donor, and mark them DONATED. Then repeat.

## Web push (Firebase)

Push is optional. Without Firebase config, donors still get email and the live in-app alert, and the onboarding "Alerts" card says so. To turn it on:

1. **Create a project** at [console.firebase.google.com](https://console.firebase.google.com). Google Analytics isn't needed.
2. **Add a web app** (Project settings > General > Your apps > `</>`). Hosting isn't needed. Copy `apiKey`, `projectId`, `messagingSenderId` and `appId` from the config snippet into `apps/web/.env.local` as `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` and `NEXT_PUBLIC_FIREBASE_APP_ID`. These are public identifiers, not secrets.
3. **Create a VAPID key** (Project settings > Cloud Messaging > Web Push certificates > Generate key pair). Put the public key in `NEXT_PUBLIC_FIREBASE_VAPID_KEY`. If Cloud Messaging shows "Firebase Cloud Messaging API (V1)" as disabled, enable it there.
4. **Create a service account for the worker** (Project settings > Service accounts > Generate new private key). From the downloaded JSON, set these in `apps/api/.env`:
   ```
   FIREBASE_PROJECT_ID=<project_id>
   FIREBASE_CLIENT_EMAIL=<client_email>
   FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```
   Keep the `\n` escapes on one line. The API turns them back into newlines. This key **is** a secret: never commit the JSON file.
5. Restart `npm run dev:web` (`NEXT_PUBLIC_*` values are inlined at build time) and the worker (`npm run worker -w @pulse/api`).

**Try it:** sign in as a demo donor, open *Edit profile* (or onboard a new donor), tap **Turn on notifications** and allow. Switch to another tab or minimise the window. A visible Pulse tab skips the system notification because the full-screen in-app alert already covers it. Then raise a matching request from the hospital console. Clicking the notification opens `/donor/requests/:id`, the incoming alert screen.

How it fits together:
- `apps/web/src/lib/push.ts` uses the Firebase SDK only to get this browser's FCM token. It saves the token via `PUT /donors/me/fcm-token`, re-sends it once per session (tokens rotate) and clears it on logout.
- `apps/web/public/push-sw.js` is a plain service worker with no Firebase code. It shows the notification and routes the click.
- The API worker sends to the stored token and forgets tokens FCM reports as dead.
- Push needs a secure context: `localhost` or HTTPS. On iOS it works only after "Add to Home Screen".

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
| `npm run dev:reset-donor -- <email>` | Dev only: reset a donor's alert/donation history (see Testing locally) |
| `docker build -f apps/api/Dockerfile -t pulse-api .` | Production image (API by default; worker: `node dist/worker.js`). Build from repo root |

## Deploy

See [DEPLOY.md](DEPLOY.md): Vercel (web), Azure Container Apps (API + worker), Neon, Upstash, Sentry, and the GitHub Actions pipeline in `.github/workflows/ci.yml`.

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
