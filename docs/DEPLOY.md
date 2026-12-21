# DEPLOY.md — Dokploy on an India region

Deployment uses [`docker-compose.dokploy.yml`](../docker-compose.dokploy.yml) (no host ports published; Dokploy's Traefik routes traffic to `web` and `admin` over `dokploy-network`).

## Shape

Six services and two external pieces:

| Service | Image / command | Notes |
|---|---|---|
| `postgres` | `postgres:17.12-alpine` | Persistent volume `pgdata`. Runs `infra/postgres/init/10-roles.sh` once on first boot to create `app_migrator`, `app_runtime`, and the `grovyn` DB. |
| `migrate` | API image, `node dist/cli/migrate.js up && node dist/cli/seed-reference.js` | One-shot; runs after `postgres` is healthy and before `api` and `worker` start. The reference seed is idempotent and keeps staff on/off choices. Also holds `DATABASE_MIGRATOR_URL` for running admin CLIs (`bootstrap-admin`, `rotate-keys`). |
| `api` | API image, `node dist/server.js` | Internal port `3000`. Health: `/healthz` (process), `/readyz` (database). Holds `DATABASE_URL` (DML only). |
| `worker` | API image, `node dist/worker.js` | A **separate service**, one instance. Emails, reminders, exports, deletions. `stop_grace_period: 35s`. |
| `web` | `infra/static/Dockerfile`, `APP=web` | Static files behind unprivileged nginx on port `8080`; proxies `/api/`, `/creators/<slug>`, `/sitemap.xml`, `/healthz`, `/readyz` to `grovyn-api:3000`. |
| `admin` | `infra/static/Dockerfile`, `APP=admin` | Same, on its own hostname. |
| Object storage | Cloudflare R2 (private bucket) | Uploads go straight from the browser via presigned PUT URLs. |
| Email | Resend (or SMTP) | Production refuses `EMAIL_PROVIDER=log`. |

Both nginx containers preserve `X-Forwarded-Proto` from Traefik/Cloudflare and re-resolve `grovyn-api:3000` via Docker DNS (`127.0.0.11`) so replacing the `api` container does not leave nginx pointing at a stale IP.

Only `web` and `admin` attach to `dokploy-network`; `postgres`, `migrate`, `api`, and `worker` stay strictly on the private `internal` network.

## 1. Postgres setup (automatic)

`postgres` runs inside the Compose stack with persistent volume `pgdata`. On first boot, `infra/postgres/init/10-roles.sh` automatically creates:
- `app_migrator` (owns the `grovyn` database, runs DDL)
- `app_runtime` (DML only; grants are created by migrations)

Just set three URL-safe passwords in Dokploy's **Environment** tab (generate with `openssl rand -hex 24`):
- `POSTGRES_PASSWORD`
- `APP_MIGRATOR_PASSWORD`
- `APP_RUNTIME_PASSWORD`

Enable Dokploy **Volume Backups** on `pgdata` (or switch to a managed Postgres with daily backups + PITR before production launch).

## 2. Object storage (Cloudflare R2)

Create a private R2 bucket (no public access). Configure a bucket CORS rule allowing browser uploads from `APP_ORIGIN`:

```json
[
  {
    "AllowedOrigins": ["https://creator.grovyn.in"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

Create an R2 API token with read/write/delete permissions scoped to that bucket only.

## 3. Create the Compose service in Dokploy

1. In Dokploy, go to your project -> **Create Service** -> **Compose**.
2. Set **Provider** to your Git repository (branch `main`).
3. Set **Compose Path** to `./docker-compose.dokploy.yml`.
4. Open the **Environment** tab and paste the contents of [`dokploy.env.example`](../dokploy.env.example), filling in every value:
   - Generate encryption and hash keys with `openssl rand -base64 32` (never reuse the local defaults in `docker-compose.yml`).
   - `NODE_ENV=production` and `COOKIE_SECURE=true` are enforced in the Compose file; starting with plain-http origins, `EMAIL_PROVIDER=log`, or missing S3 credentials is refused.
   - Set `TRUST_PROXY_HOPS=2` (Browser -> Traefik -> nginx -> API). Use `3` if Cloudflare proxy (orange cloud) is enabled in front of Dokploy.
   - Set `APP_VERSION` to the commit SHA so `/healthz` and `X-Grovyn-Version` report what is running.
   - Optional variables (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_WEBHOOK_SECRET`, `S3_PUBLIC_ENDPOINT`, `SMTP_URL`) can be left blank; blank values are treated as unset.
5. Open the **Domains** tab and add two domains (do **not** expose `api`, `worker`, or `migrate`):
   - Service `web`, Container Port `8080`, Host `creator.grovyn.in`, HTTPS enabled (Let's Encrypt).
   - Service `admin`, Container Port `8080`, Host `console.grovyn.in`, HTTPS enabled (Let's Encrypt).
6. Click **Deploy**. Dokploy builds the images, runs `migrate` to completion, starts `api` and `worker`, waits for `api` to be healthy, then starts `web` and `admin`.

> Note: If you test `docker-compose.dokploy.yml` outside Dokploy, create the external network once with `docker network create dokploy-network`.

## 4. Bootstrap the first staff member

Staff accounts are never self-registered. After the first deploy succeeds, run inside the Dokploy server (in the project's compose directory) or via Dokploy's terminal:

```bash
docker compose -f docker-compose.dokploy.yml run --rm migrate \
  node dist/cli/bootstrap-admin.js --email you@example.com --name "Your Name" --roles SUPER_ADMIN
```

It prints a one-time 24-hour invitation URL for the admin console and queues it as an email. Accepting it sets a password and enrols two-factor authentication.

(To rotate encryption keys later, run `docker compose -f docker-compose.dokploy.yml run --rm migrate node dist/cli/rotate-keys.js` after adding the new key and updating `ENCRYPTION_ACTIVE_KEY_ID`.)

## 5. Smoke check after a deploy

```bash
scripts/post-deploy-smoke.sh https://creator.grovyn.in https://console.grovyn.in <APP_VERSION>
```

It performs read-only checks against `/healthz` and `/readyz` on both hosts, reference data, directory, sitemap, landing page, admin shell, and running version. Then sign in to the console and check **Overview** and **Emails**.

## Rollback

- **Code:** deploy the previous commit (or redeploy previous `API_IMAGE` / `WEB_IMAGE` / `ADMIN_IMAGE` tags). Migrations must remain backward compatible with the previous API version for one release (add before using, remove after nothing reads it).
- **Schema:** do not run `migrate down` in production unless release notes confirm it is safe; restore from backup instead (`docs/RUNBOOK.md`).
- **Keys:** never delete an encryption key that still protects data (see rotation in `docs/RUNBOOK.md`).

## Updating & CI images (optional)

By default Dokploy builds directly from Git (`grovyn-api:prod`, `grovyn-web:prod`, `grovyn-admin:prod`). If you prefer CI-built images from a registry (e.g. GHCR), set `API_IMAGE`, `WEB_IMAGE`, and `ADMIN_IMAGE` in Dokploy's Environment tab.

## Costs

Not estimated. Cost depends on the host plan, managed Postgres tier, R2 storage and email volume; fill this in from the staging measurements in `docs/CAPACITY.md` when plans are chosen.
