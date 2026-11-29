# CLAUDE.md — Pulse

Read SPEC.md before any task. It is the source of truth for scope, data model, rules and design.

## Project
Pulse: emergency blood donor matcher. Monorepo: `apps/web` (Next.js + TS + Tailwind), `apps/api` (Express + TS, BullMQ worker as a separate entrypoint). Postgres + PostGIS, Redis, Socket.io.

## Working rules
- Do ONLY the task in the current prompt. Do not build features from other sections of SPEC.md unless asked.
- Before writing code, give a short plan (files to create/change). Then implement.
- Keep changes small and focused. No speculative abstractions.
- TypeScript strict mode. No `any` unless justified in a comment.
- Validate all request input with Zod. Use the central error handler.
- Business constants (radius ladder, intervals, rate limits, buffer) live in `apps/api/src/config/rules.ts`.
- Prisma does not support PostGIS types natively: model geo columns as `Unsupported("geography(Point,4326)")` and use `$queryRaw` / `$executeRaw` with parameters for geo reads/writes. Never string-concatenate SQL.
- Any operation that changes acceptance counts must run in a transaction with `SELECT ... FOR UPDATE` on the request row.
- Write tests for business logic (compatibility, eligibility, matching, accept locking). Run them before saying a task is done.
- Do not add new dependencies without saying why.
- Never commit secrets. Use `.env` + `.env.example`.

## When finishing a task
1. Run lint, type-check and tests; fix failures.
2. Summarise: what changed, files touched, how to test it manually.
3. Explain the one most important design decision in 3–5 lines (I need to defend this in interviews).

## Commands (fill in as the project grows)
- `docker compose up -d` — Postgres+PostGIS (:5434) and Redis (:6380)
- `npm run dev -w apps/api` / `npm run dev -w apps/web`
- `npm run worker -w apps/api`
- `npm test -w apps/api` — needs docker up; runs against `pulse_test` DB (auto-created, truncated per test)
- `npm run db:migrate -w apps/api` — Prisma migrate dev; `db:generate` regenerates the client
- `npm run db:seed -w apps/api` — demo data (empty DB only; add `-- --reset` to wipe first). Prints demo logins
