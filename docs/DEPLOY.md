# DEPLOY.md — Dokploy on an India region

Status: written for the first staging deploy (P10). Nothing here has been run on a real host yet; the steps follow the compose stack that does run locally.

## Shape

Five services and two managed pieces:

| Service | Image / command | Notes |
|---|---|---|
| `migrate` | API image, `node dist/cli/migrate.js up && node dist/cli/seed-reference.js` | One-shot; runs before the API on every deploy. The reference seed is idempotent and keeps staff on/off choices. |
| `api` | API image, `node dist/server.js` | Port 3000. Health: `/healthz` (process), `/readyz` (database). |
| `worker` | API image, `node dist/worker.js` | A **separate service**, one instance. Emails, reminders, exports, deletions. |
| `web` | `infra/static/Dockerfile`, `APP=web` | Static files behind nginx; proxies `/api/` to the API. |
| `admin` | same, `APP=admin` | Same, on its own hostname. |
| Postgres | managed (recommended) | See below. |
| Object storage | Cloudflare R2 (private bucket) | Uploads go straight from the browser. |

Put web and admin on two hostnames (for example `creator.grovyn.in` and `console.grovyn.in`). Both nginx containers proxy `/api/` to the API, so set `TRUST_PROXY_HOPS=1` and `API_UPSTREAM` on them.

## Postgres

Use a managed Postgres in an India region with daily backups and point-in-time recovery. Create two roles: `app_migrator` (owns the database, runs DDL) and `app_runtime` (DML only). Migrations create the grants. The API refuses to start while migrations are pending.

## Environment

Every variable is in `docs/CONFIG.md`. For production:

- `NODE_ENV=production` turns on the production rules: https origins, Secure cookies, a real email provider. Starting with `COOKIE_SECURE=false` or `EMAIL_PROVIDER=log` is refused.
- `APP_ORIGIN`, `ADMIN_ORIGIN` — the two https origins.
- `DATABASE_URL` (runtime role) and `DATABASE_MIGRATOR_URL` (migrator role, `migrate` only).
- `ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY_ID`, `HASH_KEY` — generate new ones (`openssl rand -base64 32`); never reuse the local defaults in `docker-compose.yml`. Store them in Dokploy's secret store.
- `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` (the sending domain needs SPF and DKIM).
- `S3_*` for R2; the bucket needs a CORS rule allowing `PUT` from `APP_ORIGIN`.
- `APP_VERSION` set to the git SHA, so `/healthz` and the `X-Grovyn-Version` header say what is running.

## Deploying

1. Build the images from a green commit (CI builds them).
2. Run `migrate` and wait for it to exit 0.
3. Roll `api`, then `worker`, then `web` and `admin`.
4. Check `/readyz`, then run the post-deploy smoke check below.

Migrations must be backward compatible with the previous API version for one release (add before you use, remove after nothing reads it), so step 2 is safe while the old API still runs.

First staff member: `node dist/cli/bootstrap-admin.js --email … --name … --roles SUPER_ADMIN` in the API container.

## Smoke check after a deploy

```bash
scripts/post-deploy-smoke.sh https://creator.grovyn.in https://console.grovyn.in <APP_VERSION>
```

It makes read-only requests: `/healthz` and `/readyz` on both hosts (the static containers proxy them to the API), the public reference data, the directory, the sitemap, the landing page and the console shell, and compares the running version. Then sign in to the console and look at Overview and Emails. Not yet run against a real host.

## Rollback

- **Code:** redeploy the previous image tag for `api`, `worker`, `web`, `admin`. Because migrations are backward compatible for one release, the previous API runs on the new schema.
- **Schema:** do not run `migrate down` in production unless the release notes say it is safe; restore from backup instead (RUNBOOK.md).
- **Keys:** never delete an encryption key that still protects data (see rotation in RUNBOOK.md).

## Costs

Not estimated. Cost depends on the host plan, managed Postgres tier, R2 storage and email volume; fill this in from the staging measurements in `docs/CAPACITY.md` when P10 chooses the plans.
