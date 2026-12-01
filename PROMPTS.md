# Pulse — Claude Code prompt sequence

How to use:
- Put SPEC.md and CLAUDE.md in the repo root first.
- Run ONE prompt per session. After it's done and tested, commit, then type `/clear` before the next prompt.
- After each prompt, run the "Understand it" prompt at the bottom. Then change one small thing yourself.
- Use Copilot for small fixes and styling tweaks between prompts to save Claude usage.

---

## Day 1 — Foundation + backend core

### Prompt 1 — Scaffold
```
Read SPEC.md and CLAUDE.md. Set up the monorepo exactly as in SPEC.md section 5:
- npm workspaces with apps/web (Next.js App Router, TS, Tailwind) and apps/api (Express, TS, strict mode)
- docker-compose.yml with postgis/postgis:16 and redis:7
- apps/api: Express app with health route, pino logging, Zod, central error handler, config/env loading, config/rules.ts with the constants from SPEC section 7
- Vitest + Supertest set up with one passing health test
- .env.example files, root README with run commands, .gitignore
Do not build any features yet. Give me the plan first, then implement.
```

### Prompt 2 — Database schema
```
Implement the Prisma schema from SPEC.md section 6 in apps/api.
- Enable the PostGIS extension in the first migration
- Geo columns as Unsupported("geography(Point,4326)") with GiST indexes added via SQL in the migration
- All enums, the unique constraint and indexes listed in the spec
- A small geo helper module (setDonorLocation, setHospitalLocation using parameterized $executeRaw)
Run the migration against docker Postgres and show me it worked.
```

### Prompt 3 — Auth and roles
```
Implement auth from SPEC.md section 8:
- register/login/refresh/logout/me with bcrypt and JWT (access + refresh in httpOnly cookies)
- role-based middleware: requireAuth, requireRole(...roles)
- HOSPITAL_STAFF users link to a hospitalId
- rate limit login and register
- tests for register, login, protected route, wrong role
```

### Prompt 4 — Donor profile, eligibility, hospitals, admin verification
```
Implement:
1. Donor endpoints from SPEC section 8 (profile, location, availability, fcm token, donations)
2. Eligibility service per SPEC section 7 (age, weight, sex-based interval, availability) returning { eligible, eligibleAgainOn, reasons[] } — with unit tests
3. Blood compatibility module (recipient -> allowed donor groups) — with unit tests covering all 8 groups
4. Hospital registration (PENDING) and admin verify/reject endpoints
5. GET /hospitals?verified=true&near=lat,lng ordered by distance
```

---

## Day 2 — Matching engine, notifications, accept flow

### Prompt 5 — Requests + family verification
```
Implement blood requests per SPEC sections 7 and 8:
- Hospital staff create requests -> OPEN immediately
- Family users create requests for a VERIFIED hospital -> PENDING_VERIFICATION
- Hospital staff confirm/reject family requests; cancel own requests
- Status transitions validated in one place (a small state machine) with tests for illegal transitions
- Do not implement matching yet; just emit an internal "request.opened" event / function call stub.
```

### Prompt 6 — Matching engine
```
Implement the matching service from SPEC section 7 "Matching":
- One parameterized PostGIS query: compatible groups, ST_DWithin radius, eligibility (interval by sex, age, weight, availability), not ACCEPTED on another OPEN request, not alerted in last 6h, not already NOTIFIED for this request; ordered by distance; batch limit
- Create DonorResponse(NOTIFIED) rows and update lastAlertedAt in a transaction
- Hook it to request.opened
- Seed-style test fixtures + tests: correct donors chosen, ineligible excluded, radius respected, no duplicates on re-run
Explain the query plan and why the GiST index is used.
```

### Prompt 7 — Queue, notifications, radius expansion
```
Add BullMQ (separate worker entrypoint: npm run worker):
- "notify" queue: one job per donor, sends email (Nodemailer, log to console in dev) and FCM web push if fcmToken exists; write NotificationLog; retries with backoff
- "expand-radius" delayed job per request using the radius ladder and timing from config (CRITICAL faster); re-runs matching for new donors only; at max radius with shortfall set an escalation flag
- "expire-requests" repeatable job for past neededBy
- Firebase Admin initialized from env; skip push gracefully if not configured
Tests for expansion logic (mock the queue).
```

### Prompt 8 — Accept flow, realtime, fulfilment
```
Implement per SPEC section 7 "Accepting" and "Fulfilment":
- POST /requests/:id/accept and /decline with SELECT ... FOR UPDATE on the request row, cap = unitsNeeded + buffer
- When cap reached: cancel pending expansion, mark remaining NOTIFIED as CANCELLED_BY_SYSTEM
- Privacy: donor phone visible to hospital only after accept; hospital contact visible to donor only after accept
- POST /responses/:id/status for ARRIVED/DONATED/NO_SHOW; DONATED creates Donation + updates lastDonationAt; FULFILLED when donated >= units
- Socket.io with JWT auth on handshake; rooms hospital:{id}, request:{id}, donor:{userId}; emit on every status change
- A concurrency test: 10 simultaneous accepts on a 2-unit request -> exactly 3 accepted (2 + buffer)
```

### Prompt 9 — Seed data
```
Write a seed script per SPEC section 11: admin, 3 verified hospitals in Ambala/Chandigarh with real-ish coordinates, 1 pending hospital, 150 donors with random but realistic groups (Indian blood-group distribution), sexes, ages, weights, last-donation dates and locations within 40 km, 2 family users. Print the demo login credentials at the end.
```

---

## Day 3 — Frontend + deploy

### Prompt 10 — Design system + donor app
```
Build the design system from SPEC section 10 in apps/web: Tailwind theme tokens for both the dark console and the warm donor side, Inter font, urgency badge component (colour + text), pulse-dot animation, ECG-line logo as inline SVG (original design).
Then build the donor screens from SPEC section 9: onboarding (with browser geolocation + Leaflet pin fallback), home with eligibility card and availability toggle, full-screen incoming alert (red, ECG animation), accepted view with map and call button, donation history.
Typed API client with cookie auth; Socket.io client for live alerts. Mobile-first and responsive.
```

### Prompt 11 — Hospital console, family, admin
```
Build the hospital console (dark emergency style, desktop-first, responsive) from SPEC section 9: live dashboard of request cards with animated counters and escalation flag, create-request form, request detail with Leaflet map (hospital + accepted donors), donor list with ARRIVED/DONATED/NO_SHOW actions, activity timeline, pending family requests with confirm/reject. All live via Socket.io.
Then family screens (raise request, live status without donor contacts) and admin hospital verification page.
Role-based routing and redirects after login.
```

### Prompt 12 — Web push
```
Add FCM web push to apps/web: service worker, permission request during onboarding, save token via PUT /donors/me/fcm-token, clicking a notification opens the incoming alert screen. Document the Firebase setup steps in README.
```

### Prompt 13 — Deployment
```
Prepare production deployment:
- Dockerfile for apps/api (multi-stage) usable for both API and worker (different start commands)
- GitHub Actions: on PR run lint, type-check, tests (with Postgres+PostGIS and Redis service containers); on main build and push the image and deploy to Azure Container Apps (API + worker)
- Prisma migrate deploy step
- Env var checklist for Vercel (web), Azure (api/worker), Neon or Supabase (Postgres with PostGIS), Upstash (Redis), Firebase, email
- CORS and cookie settings for cross-domain (Vercel <-> Azure)
- Sentry for api and web
Write DEPLOY.md with exact step-by-step instructions I will follow manually.
```

### Prompt 14 — Documentation for interviews
```
Write ARCHITECTURE.md: system diagram (mermaid), request lifecycle, the matching query explained line by line, the accept-locking design and the race it prevents, queue/job design, data model, trade-offs and what I'd do at 100x scale. End with 20 likely interview questions with concise answers. Also polish README with screenshots placeholders, features, stack, and a 'run locally in 5 minutes' section.
```

---

## "Understand it" prompt (run after every prompt above)
```
Explain what you just built as if I must defend it in an interview: walk through the key files in order, the 2-3 most important design decisions and their alternatives, and ask me 3 questions to check my understanding. Do not change any code.
```

"committed till 11" "fireshell" "start from 13"