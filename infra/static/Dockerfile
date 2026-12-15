# syntax=docker/dockerfile:1.7
# Static build of a frontend app (web or admin) served by unprivileged nginx. Build from the repository root:
#   docker build -f infra/static/Dockerfile --build-arg APP=web   -t grovyn-web .
#   docker build -f infra/static/Dockerfile --build-arg APP=admin -t grovyn-admin .
# /api/ is proxied to API_UPSTREAM (host:port) so the browser and the API share an origin (BUILD_SPEC §13).

FROM node:26.15.0-alpine AS build
ARG APP
# Public Cloudflare Turnstile site key for the web app (empty: no widget). Not a secret.
ARG VITE_TURNSTILE_SITE_KEY=""
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
RUN test -n "$APP" || (echo "build-arg APP is required (web or admin)" && exit 1)
RUN npm install -g pnpm@11.9.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter "@grovyn/${APP}..."
RUN pnpm --filter "@grovyn/${APP}" build && cp -r "apps/${APP}/dist" /out

FROM nginxinc/nginx-unprivileged:1.31.7-alpine AS runtime
COPY infra/static/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /out /usr/share/nginx/html
ENV API_UPSTREAM=api:3000
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/nginx-health || exit 1
