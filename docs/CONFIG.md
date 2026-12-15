# CONFIG.md — environment variables

Each process validates its environment at boot (zod, `apps/api/src/config/index.ts`). An invalid value stops it and names the variable, never the value. BUILD_SPEC §11 asks for a commented `.env.example` per app. This workspace's permission rules block writing `.env.*` files, so this document is the reference for now (see PROGRESS.md).

## API (`apps/api`, `node dist/server.js`)

| Variable | Default | Meaning |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production`. |
| `APP_VERSION` | `0.0.0-dev` | Build version. Returned by `/healthz` and the `X-Grovyn-Version` header. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `DATABASE_URL` | required | Runtime connection as `app_runtime` (DML only). |
| `DB_POOL_MAX` | `10` | Connections per process. |
| `DB_STATEMENT_TIMEOUT_MS` | `5000` | Per-statement limit (BUILD_SPEC §17). |
| `MIGRATIONS_DIR` | `migrations` | SQL migrations folder, relative to the working directory. The API refuses to start if any are pending. |
| `HOST` | `0.0.0.0` | Listen address. |
| `PORT` | `3000` | Listen port. |
| `CORS_ORIGINS` | empty | Comma-separated browser origins allowed with credentials, e.g. `http://localhost:5173,http://localhost:5174`. Empty means same-origin only. |
| `TRUST_PROXY_HOPS` | `0` | Reverse proxies in front of the API (Express "trust proxy"). `1` behind the web/admin nginx. |
| `BODY_LIMIT_KB` | `100` | Maximum JSON body. Larger bodies get 413 `PAYLOAD_TOO_LARGE`. |
| `SHUTDOWN_GRACE_MS` | `10000` | How long to wait for in-flight requests on SIGTERM. |
| `COOKIE_SECURE` | `true` | Secure flag on cookies. `false` only for plain-http local stacks; refused in production. |
| `CREATOR_SESSION_IDLE_DAYS` / `CREATOR_SESSION_MAX_DAYS` | `30` / `90` | Creator session idle and absolute timeouts. |
| `STAFF_SESSION_IDLE_MINUTES` / `STAFF_SESSION_MAX_HOURS` | `30` / `12` | Console session idle and absolute timeouts. |
| `DATA_DIR` | `data` | Folder with the common-password list (`data/README.md`). |
| `WEB_INDEX_URL` | unset | URL of the web app's built `index.html`. When set, `/creators/<slug>` pages are rendered into that shell (cached 5 minutes); without it the API serves a complete standalone page. |

### Security settings (API, worker, `bootstrap-admin`, `rotate-keys`)

| Variable | Default | Meaning |
|---|---|---|
| `APP_ORIGIN` | required | Public origin of the creator web app, e.g. `https://creator.grovyn.in`. Used in email links and the CSRF origin check. Must be https in production. |
| `ADMIN_ORIGIN` | required | Origin of the admin panel. Used in staff invitation links and the CSRF origin check. Must be https in production. |
| `ENCRYPTION_KEYS` | required | `id:base64` pairs, comma-separated, each 32 random bytes (`openssl rand -base64 32`). Keep every key that still encrypts data. |
| `ENCRYPTION_ACTIVE_KEY_ID` | required | Key id used for new ciphertext. Rotate: add a key, make it active, deploy, run `rotate-keys`, then remove the old key. |
| `HASH_KEY` | required | Base64 of ≥32 random bytes. HMAC key that pseudonymises IPs and emails in rate limits, duplicate checks and logs. |
| `SUPPORT_EMAIL` | `contact@grovyn.in` | Shown in emails (D8). |
| `TURNSTILE_SECRET_KEY` | unset | Cloudflare Turnstile secret. When set, the application, brand enquiry and public report forms need a valid token (ADR-021, ADR-022). Leave unset (not empty) to turn the check off. Build the web image with the matching site key (`TURNSTILE_SITE_KEY` build arg). |
| `RESEND_WEBHOOK_SECRET` | unset | Resend webhook signing secret (`whsec_…`). When set, `/api/v1/webhooks/resend` accepts bounce and complaint events (ADR-022); unset, the endpoint answers 404. Point the Resend webhook at `https://<api host>/api/v1/webhooks/resend` and select `email.bounced` and `email.complained`. Leave unset (not empty) to turn it off. |

## Worker (`node dist/worker.js`)

Uses `NODE_ENV`, `APP_VERSION`, `LOG_LEVEL`, `DATABASE_URL`, `DB_POOL_MAX` and `MIGRATIONS_DIR` as above, plus:

| Variable | Default | Meaning |
|---|---|---|
| `DB_STATEMENT_TIMEOUT_MS` | `60000` | Longer limit for jobs (BUILD_SPEC §17). |
| `WORKER_POLL_MS` | `1000` | Wait between polls when the queue is empty. |
| `WORKER_BATCH_SIZE` | `5` | Jobs claimed per poll. |
| `WORKER_LOCK_TIMEOUT_S` | `600` | A RUNNING job whose lock is older than this is treated as abandoned and claimed again. |
| `WORKER_HEARTBEAT_FILE` | unset | If set, touched after every poll. The container healthcheck reads its age. |
| `SHUTDOWN_GRACE_MS` | `30000` | How long to let the current job finish on SIGTERM. |
| `EMAIL_PROVIDER` | `log` | `smtp` (Mailpit locally), `resend` (production, D5), or `log` (development only: sends nothing, records SKIPPED; refused in production). |
| `EMAIL_FROM` | `Grovyn <no-reply@grovyn.in>` | Sender. |
| `SMTP_URL` | — | Required for `smtp`, e.g. `smtp://mailpit:1025`. |
| `RESEND_API_KEY` | — | Required for `resend`. |

The worker also needs the security settings above (it decrypts queued emails and writes claim links).

### Object storage (API and worker, from P3)

Uploads go straight from the browser to a private S3-compatible bucket (Cloudflare R2 in production, SeaweedFS locally). Set all three of bucket, key id and secret, or none: without them uploads answer 503 `STORAGE_UNAVAILABLE`. Production refuses to start without storage.

| Variable | Default | Meaning |
|---|---|---|
| `S3_ENDPOINT` | unset (AWS) | S3 API endpoint the API and worker use, e.g. `http://storage:8333` or `https://<account>.r2.cloudflarestorage.com`. |
| `S3_PUBLIC_ENDPOINT` | `S3_ENDPOINT` | Endpoint written into presigned upload URLs, i.e. the address the browser can reach (`http://127.0.0.1:8333` locally). |
| `S3_REGION` | `auto` | Signing region (`auto` for R2, `us-east-1` for SeaweedFS). |
| `S3_BUCKET` | — | Private bucket. Objects are never public: images are served as re-encoded variants by `GET /api/v1/media/{id}/{variant}`. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | — | Credentials with read, write and delete on the bucket only. |
| `S3_FORCE_PATH_STYLE` | `true` | Path-style URLs (needed for SeaweedFS; works with R2). |

The bucket must allow cross-origin `PUT` from `APP_ORIGIN` with the `Content-Type` and `Content-Length` headers (R2: bucket CORS policy).

## Migrations and seeds (`migrate`, `seed:reference`)

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_MIGRATOR_URL` | falls back to `DATABASE_URL` | Connection as `app_migrator` (owns the database, runs DDL). |
| `DATABASE_URL` | — | Used only when `DATABASE_MIGRATOR_URL` is unset. One of the two is required. |
| `MIGRATIONS_DIR`, `LOG_LEVEL`, `APP_VERSION` | as above | |

## Admin CLIs

```sh
# First console admin (D7). Prints a one-time 24 h link and queues it as an email.
docker compose run --rm api node dist/cli/bootstrap-admin.js --email you@example.com --name "Your Name"
# Re-encrypt stored secrets after changing ENCRYPTION_ACTIVE_KEY_ID.
docker compose run --rm api node dist/cli/rotate-keys.js
```

Both need `DATABASE_MIGRATOR_URL` (or `DATABASE_URL`) plus the security settings.

## Local development against the compose Postgres

Run `docker compose up -d postgres`, then from `apps/api`:

```sh
export DATABASE_MIGRATOR_URL=postgres://app_migrator:local-migrator-pw@127.0.0.1:5434/grovyn
export DATABASE_URL=postgres://app_runtime:local-runtime-pw@127.0.0.1:5434/grovyn
export CORS_ORIGINS=http://localhost:5173,http://localhost:5174
export APP_ORIGIN=http://localhost:5173 ADMIN_ORIGIN=http://localhost:5174 COOKIE_SECURE=false
export ENCRYPTION_KEYS="dev1:$(openssl rand -base64 32)" ENCRYPTION_ACTIVE_KEY_ID=dev1 HASH_KEY="$(openssl rand -base64 32)"
pnpm migrate:up && pnpm seed:reference && pnpm dev
```

The `dev`, `migrate:*` and `seed:reference` scripts also read `apps/api/.env` if it exists (Node `--env-file-if-exists`).

## docker-compose overrides

`docker-compose.yml` reads these from the shell or a root `.env` file. The defaults are for a local machine only.

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | `local-postgres-pw` | Superuser of the local container. Used only by `infra/postgres/init/10-roles.sh`. |
| `APP_MIGRATOR_PASSWORD` | `local-migrator-pw` | Password of `app_migrator`. |
| `APP_RUNTIME_PASSWORD` | `local-runtime-pw` | Password of `app_runtime`. |
| `POSTGRES_PORT` | `5434` | Host port, so it does not clash with a Postgres on 5432. |
| `S3_BUCKET` | `grovyn-media` | Private bucket created at start. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | `grovynlocal` / `grovynlocalsecret` | Storage admin credentials. |
| `S3_PORT` | `8333` | Host port of the S3 API. |
| `MAILPIT_UI_PORT` / `MAILPIT_SMTP_PORT` | `8025` / `1025` | Mail catcher. |
| `API_PORT` / `WEB_PORT` / `ADMIN_PORT` | `3000` / `8080` / `8082` | Host ports. |
| `APP_VERSION`, `LOG_LEVEL`, `CORS_ORIGINS` | as above | Passed to the api and worker. |
| `APP_ORIGIN` / `ADMIN_ORIGIN` | `http://127.0.0.1:8080` / `http://127.0.0.1:8082` | The proxied web and admin apps. |
| `ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY_ID`, `HASH_KEY` | fixed local values in the file | Public, local only. Never reuse them anywhere else. |

The compose api and worker run with `NODE_ENV=development` and `COOKIE_SECURE=false` because the local stack is plain http. The worker sends all email to Mailpit (`EMAIL_PROVIDER=smtp`).

All host ports bind to 127.0.0.1 only.
