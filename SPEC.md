# Pulse — Emergency Blood Donor Matcher

## 1. One-liner
Pulse routes urgent blood requests from verified hospitals (and hospital-confirmed family requests) to nearby, compatible, eligible donors in real time, and shows the hospital exactly who is coming.

## 2. Problem
- Emergency blood requests spread through forwarded WhatsApp messages and reach the wrong people: wrong blood group, wrong city, or donors who cannot donate yet.
- Hospitals don't know how many donors are actually on their way.
- Fake or stale requests waste donors' goodwill.

## 3. Scope

### In scope (v1)
- 4 roles: DONOR, HOSPITAL_STAFF, FAMILY, ADMIN
- Hospital registration + admin verification
- Requests raised by hospitals (go live immediately) or by families (go live only after the selected hospital confirms)
- Geo matching: compatible blood group + within radius + eligible + available
- Notifications: email + FCM web push + in-app real-time (Socket.io)
- Automatic radius expansion when too few donors accept
- Accept / decline with concurrency-safe locking
- Live request status for hospital and family ("3 of 4 donors confirmed")
- Hospital marks donors ARRIVED / DONATED / NO_SHOW
- Donation history + "eligible again on" date for donors
- Privacy: donor phone hidden until the donor accepts
- Responsive web (mobile-first for donors, desktop-first for hospital console)

### Out of scope (later)
- Blood bank inventory integration (alert donors only when no nearby bank has stock)
- PWA install, SMS, WhatsApp
- Live donor ETA on map, hospital analytics page, badges/streaks
- Multiple blood components beyond whole blood

## 4. Tech stack
| Layer | Choice |
|---|---|
| Frontend | Next.js (App Router) + TypeScript + Tailwind CSS, Leaflet + OpenStreetMap |
| Backend | Node.js + Express + TypeScript, REST, Zod validation |
| Database | PostgreSQL 16 + PostGIS, Prisma ORM (geo columns via raw SQL) |
| Queue/cache | Redis + BullMQ |
| Realtime | Socket.io |
| Notifications | Firebase Cloud Messaging (web push), Nodemailer/Resend (email) |
| Auth | JWT access + refresh tokens (httpOnly cookies), bcrypt |
| Testing | Vitest + Supertest |
| Local dev | docker-compose (postgis/postgis, redis) |
| Deploy | Vercel (web), Azure Container Apps or App Service (api + worker), Neon/Supabase Postgres, Upstash Redis, GitHub Actions, Sentry |

## 5. Repo structure
```
pulse/
  apps/
    web/        # Next.js frontend
    api/        # Express API + BullMQ worker (separate entrypoints)
  docker-compose.yml
  SPEC.md
  CLAUDE.md
  ARCHITECTURE.md   # written at the end
```

## 6. Data model
- **User**: id, name, email (unique), phone, passwordHash, role, hospitalId (nullable, for HOSPITAL_STAFF), createdAt
- **DonorProfile**: userId (PK/FK), bloodGroup, sex, dateOfBirth, weightKg, location `geography(Point,4326)`, city, lastDonationAt (nullable), isAvailable (bool), fcmToken (nullable), lastAlertedAt (nullable)
- **Hospital**: id, name, address, city, phone, licenseNumber, location `geography(Point,4326)`, verificationStatus (PENDING | VERIFIED | REJECTED), createdAt
- **BloodRequest**: id, hospitalId, createdById, source (HOSPITAL | FAMILY), patientInitials, bloodGroup, unitsNeeded, urgency (CRITICAL | HIGH | NORMAL), status (PENDING_VERIFICATION | OPEN | FULFILLED | CANCELLED | EXPIRED | REJECTED), currentRadiusKm, neededBy, notes, createdAt, updatedAt
- **DonorResponse**: id, requestId, donorId, status (NOTIFIED | ACCEPTED | DECLINED | ARRIVED | DONATED | NO_SHOW | CANCELLED_BY_SYSTEM), notifiedAt, respondedAt; unique(requestId, donorId)
- **Donation**: id, donorId, hospitalId, requestId (nullable), donatedAt
- **NotificationLog**: id, donorId, requestId, channel (EMAIL | PUSH | INAPP), sentAt, success

Indexes: GiST on DonorProfile.location and Hospital.location; (status, bloodGroup) on BloodRequest; (requestId, status) on DonorResponse.

## 7. Business rules
### Blood compatibility (recipient ← allowed donors, red cells)
| Recipient | Donors |
|---|---|
| O- | O- |
| O+ | O-, O+ |
| A- | A-, O- |
| A+ | A+, A-, O+, O- |
| B- | B-, O- |
| B+ | B+, B-, O+, O- |
| AB- | AB-, A-, B-, O- |
| AB+ | all groups |

### Donor eligibility (configurable constants; verify against current NBTC guidelines)
- Age 18–65, weight ≥ 45 kg
- Minimum interval since last donation: 90 days (male), 120 days (female)
- isAvailable = true
- Not currently ACCEPTED on another OPEN request
- Not alerted in the last 6 hours (rate limit)

### Matching
1. Request becomes OPEN → matching job runs.
2. Query donors where compatible group AND `ST_DWithin(location, hospital.location, radius)` AND eligible; order by distance; limit batch (e.g. 25 × unitsNeeded).
3. Create DonorResponse(NOTIFIED) rows, enqueue notification jobs.
4. Radius ladder: 5 km → 10 km → 20 km → 35 km. Every 10 minutes (CRITICAL: 5 minutes), if accepted < unitsNeeded, expand and notify new donors only.
5. At max radius with shortfall → flag request "needs escalation" on the hospital dashboard.

### Accepting (concurrency-safe)
- In one transaction: `SELECT ... FOR UPDATE` the request row, count ACCEPTED+ARRIVED+DONATED responses, accept only if count < unitsNeeded + buffer (buffer = 1). Otherwise return "already covered, thank you".
- When the cap is reached: stop expansion, mark remaining NOTIFIED as CANCELLED_BY_SYSTEM, push "request covered" update.
- After accepting: donor sees hospital address, phone, map; hospital sees donor name + phone.

### Fulfilment
- Hospital marks each accepted donor ARRIVED → DONATED or NO_SHOW.
- DONATED creates a Donation and sets lastDonationAt.
- Request becomes FULFILLED when DONATED count ≥ unitsNeeded.
- Requests past neededBy become EXPIRED (scheduled job).

### Family requests
- Family picks a VERIFIED hospital from a list → request is PENDING_VERIFICATION.
- Hospital staff confirm → OPEN, or reject → REJECTED (family sees reason).
- Family sees live status but never sees donor phone numbers.

## 8. API (REST, prefix /api)
- Auth: POST /auth/register, /auth/login, /auth/refresh, /auth/logout; GET /auth/me
- Donor: GET/PUT /donors/me, PUT /donors/me/location, PUT /donors/me/availability, GET /donors/me/alerts, GET /donors/me/donations, PUT /donors/me/fcm-token
- Hospitals: POST /hospitals (register), GET /hospitals?verified=true&near=lat,lng
- Admin: GET /admin/hospitals?status=PENDING, POST /admin/hospitals/:id/verify, POST /admin/hospitals/:id/reject
- Requests: POST /requests, GET /requests/:id, GET /hospital/requests (staff), POST /requests/:id/confirm, POST /requests/:id/reject, POST /requests/:id/cancel, GET /family/requests
- Responses: POST /requests/:id/accept, POST /requests/:id/decline, POST /responses/:id/status (ARRIVED | DONATED | NO_SHOW)
- Socket.io rooms: `hospital:{id}`, `request:{id}`, `donor:{userId}`

## 9. Screens
### Donor (mobile-first, light/warm)
1. Onboarding: blood group, sex, DOB, weight, location (browser geolocation or map pin), push permission
2. Home: eligibility status card ("Eligible now" / "Eligible again on 14 Feb"), availability toggle, active alert if any
3. Incoming alert (full-screen, emergency style): blood group, hospital, distance, urgency, units needed, Accept / Decline
4. Accepted view: hospital address, map, call button, "I'm on my way"
5. Donation history

### Hospital console (desktop-first, dark emergency style)
1. Live dashboard: active requests as cards with live counters (notified / accepted / arrived / donated), urgency colour, radius ring, escalation flag
2. Create request form
3. Request detail: map with hospital + accepted donors, donor list with status buttons, activity timeline
4. Pending family requests: confirm / reject

### Family
1. Raise request (select verified hospital)
2. Track status (live progress, no donor contact details)

### Admin
1. Pending hospitals list: verify / reject

## 10. Design direction: "emergency, but human"
- **Hospital console**: dark background (#0B0F14, surfaces #121821), signal red #E5484D (CRITICAL), amber #F5A524 (HIGH), blue-grey #8B98A9 (NORMAL), green #30A46C (fulfilled). Tabular monospace numbers for counters. A live "pulse" dot animation on active requests.
- **Donor & family side**: warm off-white (#FFF8F5), deep red primary (#C8102E), rounded cards, soft shadows, friendly human copy ("Someone nearby needs you").
- **Incoming alert screen**: full-bleed red with a heartbeat (ECG line) animation — the one moment the donor side looks like an emergency.
- Font: Inter (or Geist). Logo: an ECG line forming a drop — original, simple.
- Accessibility: never rely on colour alone; urgency always also shown as text.

## 11. Non-functional
- Zod validation on every input; centralized error handler
- Rate limit auth and request-creation endpoints
- Structured logging (pino); Sentry in production
- Seed script: 1 admin, 3 verified hospitals in Ambala/Chandigarh, 1 pending hospital, 150 donors spread around them with mixed groups and last-donation dates, 2 family users
- Tests: compatibility matrix, eligibility rules, matching query, accept-locking race test

## 12. Interview talking points
Geo indexing (GiST + ST_DWithin), queues vs in-request work, race conditions and row locks, rate limiting, radius expansion as a scheduled job, role-based access, privacy-by-design.
