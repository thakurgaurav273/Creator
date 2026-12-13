# syntax=docker/dockerfile:1.7
# API, worker and CLIs (migrate, seed-reference) in one image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t grovyn-api .
# Run: `node dist/server.js` (default), `node dist/worker.js`, `node dist/cli/migrate.js up`,
# `node dist/cli/seed-reference.js`, `node dist/cli/bootstrap-admin.js --email … --name …`, `node dist/cli/rotate-keys.js`.

FROM node:26.15.0-alpine AS build
RUN npm install -g pnpm@11.9.0
WORKDIR /repo
# Dependencies first so they are cached until the lockfile changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @grovyn/api...
RUN pnpm --filter @grovyn/api build
# Production dependencies only, as a standalone folder.
RUN pnpm --filter @grovyn/api deploy --prod --legacy /out

FROM node:26.15.0-alpine AS runtime
ENV NODE_ENV=production \
    MIGRATIONS_DIR=migrations
WORKDIR /app
COPY --from=build --chown=root:root /out/node_modules ./node_modules
COPY --from=build --chown=root:root /out/package.json ./package.json
COPY --from=build --chown=root:root /repo/apps/api/dist ./dist
COPY --from=build --chown=root:root /repo/apps/api/migrations ./migrations
COPY --from=build --chown=root:root /repo/apps/api/data ./data
# Files are owned by root and read-only for the app user.
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/server.js"]
