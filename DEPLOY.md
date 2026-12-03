# Deploying Pulse

Production layout:

```
                       ┌──────────────── Azure Container Apps (env: pulse-env) ───────────────┐
 Browser ──HTTPS──► Vercel (apps/web)       pulse-api    (node dist/server.js, ingress :4000) │
    │                                       pulse-worker (node dist/worker.js, no ingress)    │
    └──── fetch + Socket.io (cookies) ────► pulse-api                                          │
                                           └────────────┬───────────────────┬─────────────────┘
                                                        ▼                   ▼
                                              Neon Postgres+PostGIS    Upstash Redis (BullMQ + pub/sub)
 Worker ──► SMTP (email), Firebase Cloud Messaging (push)          Errors ──► Sentry (api, worker, web)
```

One Docker image (`apps/api/Dockerfile`) runs as both the API and the worker. Only the start command differs.

What `.github/workflows/ci.yml` does:

- **Pull requests:** lint, type-check, tests (PostGIS and Redis service containers) and a Docker build.
- **Push to `main`:** the same checks, then:
  1. Push the image to GHCR.
  2. Run `prisma migrate deploy`.
  3. Roll out the worker, then the API.
  4. Wait for the new revisions to be ready and curl `/api/health`.

Vercel deploys the web app on its own from the same pushes.

Do the steps in order. Some values are only known after an earlier step (the API URL, the Vercel URL). Every value you collect goes into one local file, `.env.deploy`, described in step 0.

---

## 0. Before you start

Install the following tools, and create an account on each service:

| Tool | Check | Install |
|---|---|---|
| Azure CLI | `az version` | `brew install azure-cli` |
| jq | `jq --version` | `brew install jq` |
| openssl | `openssl version` | preinstalled on macOS |

Accounts: Azure (Azure for Students works), GitHub, Vercel, Neon, Upstash, Firebase, Sentry, and an email sender (step 4).

Create **`.env.deploy`** in the repo root. The existing `.env.*` rule in `.gitignore` keeps it out of git; check with `git check-ignore .env.deploy`. You will fill it in as you go:

```bash
# .env.deploy. Never commit. Values in double quotes.
GH_OWNER="AnngadKhuranaa"
GH_REPO="Blood_Donor"
IMAGE="ghcr.io/anngadkhuranaa/pulse-api"   # lowercase

RG="pulse-rg"            # must match AZURE_RESOURCE_GROUP in ci.yml
LOCATION="centralindia"
ACA_ENV="pulse-env"

DATABASE_URL=""          # step 1, pooled
DIRECT_DATABASE_URL=""   # step 1, direct
REDIS_URL=""             # step 2

FIREBASE_PROJECT_ID=""   # step 3
FIREBASE_CLIENT_EMAIL=""
FIREBASE_PRIVATE_KEY=""  # one line with literal \n, as in apps/api/.env

SMTP_HOST=""             # step 4
SMTP_PORT="587"
SMTP_USER=""
SMTP_PASS=""
EMAIL_FROM=""

SENTRY_DSN_API=""        # step 5
SENTRY_DSN_WEB=""

JWT_ACCESS_SECRET=""     # step 6
JWT_REFRESH_SECRET=""

GHCR_PAT=""              # step 7

WEB_URL="https://pulse-xxxx.vercel.app"   # step 10, no trailing slash
```

Load it into your shell whenever a step uses `$VARS`. Open a new terminal tab and run:

```bash
cd ~/College/Projects/blood-donor
set -a; source .env.deploy; set +a
```

---

## 1. Postgres with PostGIS (Neon)

1. Go to [console.neon.tech](https://console.neon.tech) and click **New project**.
   - Postgres version: **16** (matches local docker).
   - Region: the AWS region closest to your Azure region (Singapore, or Mumbai if offered).
2. **Dashboard > Connect**, database `neondb`:
   - With **Connection pooling ON**, copy the URL (its host contains `-pooler`) into `DATABASE_URL`.
   - With pooling **OFF**, copy the URL into `DIRECT_DATABASE_URL`.
   - Both URLs must end in `?sslmode=require`. Add it if missing.
3. You don't need to enable PostGIS by hand. The first migration runs `CREATE EXTENSION IF NOT EXISTS postgis`, and Neon allows that.

Why two URLs:

- The apps use the **pooled** URL, so connections stay cheap.
- Migrations use the **direct** URL, because `prisma migrate` takes advisory locks and those don't survive a transaction pooler.
- The accept flow's `SELECT … FOR UPDATE` runs inside one transaction, so the pooler handles it correctly.

Neon's free tier suspends an idle database. The worker runs an expiry job every minute, which keeps the database awake around the clock. Check your monthly compute usage in the Neon dashboard after a few days.

<details><summary>Using Supabase instead</summary>

**Project Settings > Database > Connection string**:

- Use the **Transaction pooler** URL (port 6543) for `DATABASE_URL`.
- Use the **Session pooler** URL (port 5432) for `DIRECT_DATABASE_URL`. Supabase's own "Direct connection" is IPv6-only on the free plan, and GitHub runners can't reach it.

Append `?sslmode=require` to both. PostGIS is available, and the migration enables it.
</details>

## 2. Redis (Upstash)

1. Go to [console.upstash.com](https://console.upstash.com) and click **Create database**. Pick the region closest to Azure. Leave **Eviction OFF**: BullMQ needs `noeviction`, or queued jobs can silently vanish.
2. On the database page, copy the **`rediss://default:…@….upstash.io:6379`** URL into `REDIS_URL`. It must start with `rediss://` (TLS).
3. Watch the request count during the first days. BullMQ workers poll Redis even when idle, which can hit the free tier's command limit. If they do, move to a fixed-price plan.

## 3. Firebase (push)

If you already set up push locally (README > "Web push (Firebase)"), reuse that project:

- **Worker (Azure):** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` from the service account JSON. These are the same values as in `apps/api/.env`, and the private key **is a secret**.
- **Web (Vercel):** the five `NEXT_PUBLIC_FIREBASE_*` values from `apps/web/.env.local`. They are public identifiers.

No Firebase domain allow-list is needed for FCM web push. Push needs HTTPS, which Vercel provides.

## 4. Email (SMTP)

Pick one:

- **Gmail (quickest for a demo, ~500 mails/day).** Turn on 2-Step Verification on the account, then create an App password at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
  ```
  SMTP_HOST="smtp.gmail.com"  SMTP_PORT="587"  SMTP_USER="<you>@gmail.com"
  SMTP_PASS="<16-char app password>"  EMAIL_FROM="Pulse <<you>@gmail.com>"
  ```
- **Brevo (free 300/day, better deliverability).** Go to **SMTP & API > SMTP** and use `smtp-relay.brevo.com`, port 587, plus the SMTP login and key it shows. `EMAIL_FROM` must be a sender you verified in Brevo.

Port 465 switches to implicit TLS automatically (`apps/api/src/modules/notifications/email.ts`).

## 5. Sentry

1. Go to [sentry.io](https://sentry.io) and create an organisation. Then create **two projects**:
   - `pulse-api`, platform **Node.js** (used by both API and worker; events carry a `service` tag).
   - `pulse-web`, platform **Next.js**.

   Skip the wizards. The code is already wired.
2. Copy each project's DSN (**Project Settings > Client Keys**) into `SENTRY_DSN_API` and `SENTRY_DSN_WEB`.
3. For readable web stack traces, create an **Organization Auth Token** at **Settings > Auth Tokens** (scope: source maps upload). It goes into Vercel only (step 9).

What gets reported:

- **API:** unexpected 500s only. 4xx responses are normal client behaviour.
- **Worker:** jobs that failed their *last* retry.
- **Both:** uncaught exceptions.
- **Web:** browser errors and server render errors.

Cookies, headers, request bodies and DB parameters are not sent (see `dataCollection` in `apps/api/src/lib/sentry.ts`). Releases are tagged with the git SHA.

## 6. JWT secrets

```bash
openssl rand -hex 32   # -> JWT_ACCESS_SECRET
openssl rand -hex 32   # -> JWT_REFRESH_SECRET (must differ)
```

Changing either secret later logs everyone out.

## 7. GitHub: secrets and image pull token

1. **Pull token for Azure.** Go to github.com > Settings > Developer settings > Personal access tokens > **Tokens (classic)** > Generate new token (classic).
   - Scope: **`read:packages` only**.
   - Expiry: as long as you need the demo.

   Save it as `GHCR_PAT`. GHCR needs a *classic* token, because fine-grained tokens don't cover container packages.
2. **Production environment.** Repo > Settings > Environments > **New environment** named exactly `production`. Optional: add yourself as a required reviewer, so every deploy waits for your click.
3. In that environment, add **Environment secrets**:

   | Secret | Value |
   |---|---|
   | `DIRECT_DATABASE_URL` | the direct Neon URL from step 1 |
   | `AZURE_CLIENT_ID` | from step 8.4 |
   | `AZURE_TENANT_ID` | from step 8.4 |
   | `AZURE_SUBSCRIPTION_ID` | from step 8.4 |

   The image push needs no secret. It uses the workflow's built-in `GITHUB_TOKEN`.

## 8. Azure

### 8.1 Sign in and register providers (once per subscription)

```bash
az login
az account show --query "{name:name, id:id}" -o table   # make sure the right subscription is active
az extension add --name containerapp --upgrade
az provider register --namespace Microsoft.App --wait
az provider register --namespace Microsoft.OperationalInsights --wait
```

### 8.2 Resource group and Container Apps environment

```bash
az group create -n "$RG" -l "$LOCATION"
az containerapp env create -n "$ACA_ENV" -g "$RG" -l "$LOCATION"   # takes a few minutes
```

If you get `RequestDisallowedByPolicy`, your subscription limits regions (common on student subscriptions). Set `LOCATION="southeastasia"` or another allowed region, then retry.

### 8.3 Publish the first image

The Container Apps need an image to exist before they can be created. Commit and push this branch to `main`. The pipeline will then:

- Pass **check**.
- Push the image (**image** job).
- Migrate the Neon database (**migrate** job, which uses `DIRECT_DATABASE_URL`).
- **Fail at deploy.** This is expected the first time, because the apps don't exist yet.

Confirm the image exists: github.com > your profile > **Packages** > `pulse-api`.

### 8.4 GitHub → Azure login (OIDC, no stored Azure password)

```bash
APP_ID=$(az ad app create --display-name pulse-github-deploy --query appId -o tsv)
az ad sp create --id "$APP_ID" -o none
az ad app federated-credential create --id "$APP_ID" --parameters "{
  \"name\": \"github-production\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"repo:$GH_OWNER/$GH_REPO:environment:production\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"
az role assignment create --assignee "$APP_ID" --role Contributor \
  --scope "$(az group show -n "$RG" --query id -o tsv)" -o none

echo "AZURE_CLIENT_ID=$APP_ID"
echo "AZURE_TENANT_ID=$(az account show --query tenantId -o tsv)"
echo "AZURE_SUBSCRIPTION_ID=$(az account show --query id -o tsv)"
```

Put the three printed values into the `production` environment secrets (step 7.3).

- The federated credential trusts only workflow jobs in this repo that run in the `production` environment.
- The role is limited to the `pulse-rg` resource group.

> If `az ad app create` fails with *Insufficient privileges*, your directory (often a university tenant) doesn't let you register apps. In that case:
> - The pipeline still builds, pushes and migrates. Only its deploy job will fail.
> - After each push to `main`, deploy by hand with the two `az containerapp update` commands from the `deploy` job in `ci.yml`, using `IMAGE=$IMAGE:<commit sha>`.

### 8.5 Create the two Container Apps

Both processes load the same config schema, so they get the same secrets and settings. The worker uses `APP_URL` for links in emails and push, and the JWT secrets are required at startup even though the worker never signs tokens.

For now, `CORS_ORIGIN`/`APP_URL` point at your expected Vercel URL. Step 10 corrects them if the URL differs.

```bash
SECRETS=(
  "database-url=$DATABASE_URL"
  "redis-url=$REDIS_URL"
  "jwt-access-secret=$JWT_ACCESS_SECRET"
  "jwt-refresh-secret=$JWT_REFRESH_SECRET"
  "smtp-pass=$SMTP_PASS"
  "firebase-private-key=$FIREBASE_PRIVATE_KEY"
)
ENV_VARS=(
  NODE_ENV=production
  LOG_LEVEL=info
  DATABASE_URL=secretref:database-url
  REDIS_URL=secretref:redis-url
  JWT_ACCESS_SECRET=secretref:jwt-access-secret
  JWT_REFRESH_SECRET=secretref:jwt-refresh-secret
  SMTP_PASS=secretref:smtp-pass
  FIREBASE_PRIVATE_KEY=secretref:firebase-private-key
  "SMTP_HOST=$SMTP_HOST" "SMTP_PORT=$SMTP_PORT" "SMTP_USER=$SMTP_USER" "EMAIL_FROM=$EMAIL_FROM"
  "FIREBASE_PROJECT_ID=$FIREBASE_PROJECT_ID" "FIREBASE_CLIENT_EMAIL=$FIREBASE_CLIENT_EMAIL"
  "SENTRY_DSN=$SENTRY_DSN_API" SENTRY_ENVIRONMENT=production
  "APP_URL=$WEB_URL" "CORS_ORIGIN=$WEB_URL" COOKIE_SAMESITE=none
)
REGISTRY=(--registry-server ghcr.io --registry-username "$GH_OWNER" --registry-password "$GHCR_PAT")

# API: public HTTPS ingress -> port 4000. Exactly 1 replica (see "Scaling" below).
az containerapp create -n pulse-api -g "$RG" --environment "$ACA_ENV" \
  --image "$IMAGE:latest" "${REGISTRY[@]}" \
  --ingress external --target-port 4000 \
  --cpu 0.5 --memory 1.0Gi --min-replicas 1 --max-replicas 1 \
  --secrets "${SECRETS[@]}" --env-vars "${ENV_VARS[@]}" PORT=4000 -o none

# Worker: no ingress, same image, different command. Always on (it runs the expiry scheduler).
az containerapp create -n pulse-worker -g "$RG" --environment "$ACA_ENV" \
  --image "$IMAGE:latest" "${REGISTRY[@]}" \
  --command node --args dist/worker.js \
  --cpu 0.25 --memory 0.5Gi --min-replicas 1 --max-replicas 1 \
  --secrets "${SECRETS[@]}" --env-vars "${ENV_VARS[@]}" -o none

API_FQDN=$(az containerapp show -n pulse-api -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
echo "API: https://$API_FQDN/api"
curl -s "https://$API_FQDN/api/health"     # {"status":"ok",...}
```

If health doesn't answer within a minute, read the logs. A missing or invalid environment variable prints `Invalid environment variables:` and the process exits.

```bash
az containerapp logs show -n pulse-api -g "$RG" --tail 50
az containerapp logs show -n pulse-worker -g "$RG" --tail 50   # expect "Worker started"
```

Now verify the CI deploy path: GitHub > Actions > the failed run > **Re-run failed jobs**. Deploy should go green, ending with the health check.

## 9. Vercel (web)

1. On [vercel.com/new](https://vercel.com/new), import the GitHub repo.
   - **Root Directory: `apps/web`**. Vercel detects Next.js and installs from the repo root, since npm workspaces share one lockfile.
2. Before the first deploy, under **Environment Variables**, add the following. Set them for **Production** only; see the note on previews below.

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_API_URL` | `https://<API_FQDN>/api` (printed in 8.5) |
   | `NEXT_PUBLIC_FIREBASE_API_KEY`, `_PROJECT_ID`, `_MESSAGING_SENDER_ID`, `_APP_ID`, `_VAPID_KEY` | from step 3 |
   | `NEXT_PUBLIC_SENTRY_DSN` | `SENTRY_DSN_WEB` |
   | `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `production` |
   | `SENTRY_ORG`, `SENTRY_PROJECT` | your org slug, `pulse-web` |
   | `SENTRY_AUTH_TOKEN` | the org auth token (mark **Sensitive**) |

3. Deploy. `NEXT_PUBLIC_*` values are baked in at build time, so **any change to them needs a redeploy** (Deployments > ⋯ > Redeploy).
4. Optional, to skip web builds when only the API changed: Settings > Git > **Ignored Build Step**:
   `git diff --quiet HEAD^ HEAD -- . ../../package-lock.json`

Preview deployments get their own `*.vercel.app` URLs. Those URLs aren't in `CORS_ORIGIN`, so logins from a preview are refused. That is intentional: previews shouldn't talk to production data.

## 10. Point the API at the real web URL

Copy the production URL Vercel shows (for example `https://pulse-abc.vercel.app`, no trailing slash). Set `WEB_URL` in `.env.deploy`, reload the file, then run:

```bash
for app in pulse-api pulse-worker; do
  az containerapp update -n "$app" -g "$RG" --set-env-vars "APP_URL=$WEB_URL" "CORS_ORIGIN=$WEB_URL" -o none
done
```

To allow more than one origin later (for example a custom domain *and* the vercel.app URL), use a comma-separated `CORS_ORIGIN`.

## 11. Demo data (optional)

The seed refuses to run when `NODE_ENV=production`, so run it from your laptop against Neon. It needs an empty database (add `-- --reset` to wipe first):

```bash
DATABASE_URL="$DIRECT_DATABASE_URL" npm run db:seed -w @pulse/api
```

**Caution:** every demo account, including the **admin**, uses the password printed by the seed. That password is in the public repo. Fine for a portfolio demo; reset the database (or don't seed) for anything real.

## 12. Check it works

| Check | How |
|---|---|
| API up | `curl https://$API_FQDN/api/health` |
| Login + cookies | Log in on the Vercel URL. In DevTools > Application > Cookies, select the **API** domain: `pulse_access` shows `HttpOnly`, `Secure`, `SameSite=None`, `Partitioned` |
| Realtime | DevTools > Network > WS: a `socket.io/?EIO=4&transport=websocket` request with status **101** |
| Matching | As a hospital, raise a request. As a matching donor in another browser, the alert arrives |
| Worker | `az containerapp logs show -n pulse-worker -g "$RG" --follow` shows `Job completed` for `notify` / `expand-radius` |
| Email / push | The donor receives an email; push arrives if notifications are on and the tab is in the background |
| Sentry (web) | Browser console on the site: `setTimeout(() => { throw new Error("Sentry web test") })` → appears in `pulse-web` |
| Sentry (api) | Command below → appears in `pulse-api` |
| CSRF guard | `curl -i -X POST -H "Origin: https://evil.example" https://$API_FQDN/api/auth/logout` → `403 FORBIDDEN_ORIGIN` |

```bash
az containerapp exec -n pulse-api -g "$RG" --command sh
# then, inside the container shell:
node -e "import('./dist/lib/sentry.js').then(async (s) => { s.initSentry('api'); s.reportError(new Error('Sentry api test')); await s.flushSentry(); })"
exit
```

---

## Cross-domain cookies and CORS: what is configured and why

The API authenticates with httpOnly cookies, and the web app calls it from another origin with `credentials: "include"`, for both `fetch` and Socket.io.

**Mode A: no custom domain (what the steps above set up). `COOKIE_SAMESITE=none`.**

- `*.vercel.app` and `*.azurecontainerapps.io` are separate *sites* (both are on the Public Suffix List), so the API's cookies are **third-party** cookies.
- Browsers only send third-party cookies if they are `SameSite=None; Secure`. We also set `Partitioned` (CHIPS), which keeps the cookie working in Chrome even when third-party cookies are blocked. The cookie is keyed to the Vercel site, which is the only place it is used anyway.
- **Safari and some privacy settings still block third-party cookies.** There, login appears to succeed but the next request is 401. The real fix is Mode B.
- `SameSite=None` gives up the CSRF protection that `Lax` provided. `apps/api/src/middleware/originCheck.ts` restores it: any POST/PUT/PATCH/DELETE whose `Origin` header is not in `CORS_ORIGIN` gets a 403.

**Mode B: custom domain (recommended). `COOKIE_SAMESITE=lax`.**

With `app.example.com` (Vercel) and `api.example.com` (Azure), both hosts are the same *site*. The cookies become first-party and work in every browser, including Safari, and `Lax` blocks cross-site POSTs again (the Origin check stays on as a second layer). Cookies stay host-only on `api.example.com`; no `Domain` attribute is needed.

1. **Vercel:** Project > Settings > Domains > add `app.example.com`, then create the DNS record it asks for.
2. **Azure:** create the DNS records first:
   ```bash
   az containerapp show -n pulse-api -g "$RG" --query properties.customDomainVerificationId -o tsv
   # DNS: CNAME  api        -> <API_FQDN>
   #      TXT    asuid.api  -> <the verification id above>
   az containerapp hostname add  -n pulse-api -g "$RG" --hostname api.example.com
   az containerapp hostname bind -n pulse-api -g "$RG" --hostname api.example.com \
     --environment "$ACA_ENV" --validation-method CNAME   # free managed TLS certificate
   ```
3. Switch the config:
   ```bash
   for app in pulse-api pulse-worker; do
     az containerapp update -n "$app" -g "$RG" -o none --set-env-vars \
       COOKIE_SAMESITE=lax APP_URL=https://app.example.com CORS_ORIGIN=https://app.example.com
   done
   ```
4. **Vercel:** set `NEXT_PUBLIC_API_URL=https://api.example.com/api` and redeploy.

Other settings involved:

- **CORS** (`apps/api/src/app.ts`, `realtime/socket.ts`): explicit origins from `CORS_ORIGIN`, with `credentials: true`. A `*` origin is never allowed with credentials.
- **`trust proxy`**: set to 1 in production. Azure ingress is the single proxy, so `req.ip` is the real client IP and rate limits are per client rather than one shared bucket.
- **WebSockets:** Container Apps ingress supports them out of the box.

---

## Environment variable checklist

### Azure: `pulse-api` and `pulse-worker` (identical)

| Variable | Secret? | Value |
|---|---|---|
| `NODE_ENV` | | `production` |
| `PORT` | | `4000` (API only; the default) |
| `LOG_LEVEL` | | `info` |
| `DATABASE_URL` | ✅ | Neon **pooled** URL, `?sslmode=require` |
| `REDIS_URL` | ✅ | Upstash `rediss://…` |
| `APP_URL` | | web URL, e.g. `https://pulse-abc.vercel.app` (links in email and push) |
| `CORS_ORIGIN` | | web origin(s), comma-separated, no trailing slash |
| `COOKIE_SAMESITE` | | `none` (vercel.app + azurecontainerapps.io) or `lax` (custom domain) |
| `JWT_ACCESS_SECRET` | ✅ | `openssl rand -hex 32` |
| `JWT_REFRESH_SECRET` | ✅ | `openssl rand -hex 32`, different from the access secret |
| `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`, `BCRYPT_ROUNDS` | | optional (defaults 900 / 604800 / 12) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `EMAIL_FROM` | | step 4 |
| `SMTP_PASS` | ✅ | step 4 |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` | | service account JSON |
| `FIREBASE_PRIVATE_KEY` | ✅ | service account JSON, `\n`-escaped |
| `SENTRY_DSN` | | `pulse-api` DSN |
| `SENTRY_ENVIRONMENT` | | `production` |
| `SENTRY_RELEASE` | | set automatically in the image (git SHA) |

✅ = stored as a Container App secret and referenced with `secretref:`. These never show up in `az containerapp show` output.

### Vercel: `apps/web` (Production)

| Variable | Secret? | Value |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | | `https://<api host>/api` |
| `NEXT_PUBLIC_FIREBASE_API_KEY` / `_PROJECT_ID` / `_MESSAGING_SENDER_ID` / `_APP_ID` / `_VAPID_KEY` | | Firebase web app config + VAPID public key |
| `NEXT_PUBLIC_SENTRY_DSN` | | `pulse-web` DSN |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | | `production` |
| `SENTRY_ORG`, `SENTRY_PROJECT` | | for source map upload |
| `SENTRY_AUTH_TOKEN` | ✅ | org auth token (build time only) |

### GitHub: environment `production`

| Secret | Value |
|---|---|
| `DIRECT_DATABASE_URL` | Neon **direct** URL (migrations) |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | step 8.4 |

### Service-side settings

- **Neon / Supabase:** two URLs (pooled for apps, direct for migrations). PostGIS is enabled by the first migration.
- **Upstash:** TLS URL (`rediss://`), eviction **off**, region near Azure.
- **Firebase:** Cloud Messaging API (V1) enabled, web app, VAPID key pair, service account key.
- **Email:** SMTP credentials and a verified sender.

---

## Day-2 operations

- **Deploy:** merge to `main`. Migrations run before the rollout, so each migration must work with the *currently running* code. Add columns and tables freely; rename or drop only in a later release, once no running code uses them.
- **Rollback:** redeploy an older image, `az containerapp update -n pulse-api -g "$RG" --image "$IMAGE:<old sha>"`, and the same for `pulse-worker`. Migrations are not rolled back, which is another reason to keep them backward compatible.
- **Logs:** `az containerapp logs show -n pulse-api -g "$RG" --follow` (JSON from pino).
- **Change a secret:**
  ```bash
  az containerapp secret set -n pulse-api -g "$RG" --secrets "smtp-pass=<new>"
  az containerapp revision restart -n pulse-api -g "$RG" \
    --revision "$(az containerapp show -n pulse-api -g "$RG" --query properties.latestRevisionName -o tsv)"
  ```
  Do the same for `pulse-worker`. Secrets are read at startup.
- **Scaling:** both apps are pinned to 1 replica on purpose.
  - The **API** keeps Socket.io rooms in memory. Events from the worker reach every API replica via Redis, but events raised inside the API (for example a donor accepting) are emitted only on the replica that handled them. Scaling the API to more than one replica needs `@socket.io/redis-adapter` plus sticky sessions (`az containerapp ingress sticky-sessions set --affinity sticky`).
  - The **worker** can scale out safely, since BullMQ distributes jobs. Raise `--max-replicas` if notification backlogs appear.
  - Neither app should scale to zero. The worker must always run, and a cold API drops sockets.
- **Cost:** two always-on apps (0.5 + 0.25 vCPU) go beyond the Container Apps free monthly grant. Expect a small monthly charge against Azure credit. Check Cost Management after the first week. Neon, Upstash, Sentry and Vercel stay on free tiers at demo traffic.
- **Image size:** the runtime image is about 1 GB uncompressed. Most of that is the Prisma CLI, which npm installs as a peer of `@prisma/client` (see the comment in the Dockerfile). It only slows cold pulls; trimming it is a follow-up.
