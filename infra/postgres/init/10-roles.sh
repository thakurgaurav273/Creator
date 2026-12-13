#!/bin/sh
# Runs once, when the Postgres data volume is first created (docker-entrypoint-initdb.d).
# Creates the two roles from BUILD_SPEC §6 and the application database:
#   app_migrator  owns the database and runs migrations and seeds (DDL)
#   app_runtime   used by the API and worker; DML only (granted by migration 0001)
# A managed Postgres in production needs the same three statements run once by an admin (docs/DECISIONS.md ADR-011).
set -eu
: "${APP_DB:?}" "${APP_MIGRATOR_PASSWORD:?}" "${APP_RUNTIME_PASSWORD:?}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v db="$APP_DB" -v migrator_password="$APP_MIGRATOR_PASSWORD" -v runtime_password="$APP_RUNTIME_PASSWORD" <<'SQL'
CREATE ROLE app_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE app_runtime LOGIN PASSWORD :'runtime_password';
CREATE DATABASE :"db" OWNER app_migrator;
GRANT CONNECT ON DATABASE :"db" TO app_runtime;
SQL
