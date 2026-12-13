import type { Services } from './app';
import type { SecurityConfig } from './config';
import { keyRingOf, type ServiceDeps } from './deps';
import type { Db } from './db/pool';
import { createAuthResolver, type AuthResolver } from './http/context';
import { createRateLimiter } from './lib/rate-limit';
import { createAdminApplicationService } from './modules/admin-applications/service';
import { createAdmissionService } from './modules/admission/service';
import { createApplicationService } from './modules/applications/service';
import type { PasswordPolicy } from './modules/auth/passwords';
import { createAuthService } from './modules/auth/service';
import { createSessionStore, type SessionConfig } from './modules/auth/sessions';
import { createStaffService } from './modules/staff/service';

// Builds the services once per process (server, worker, CLIs, tests) from config and a database handle.

export interface WireInput {
  db: Db;
  security: SecurityConfig;
  passwords: PasswordPolicy;
  sessions: SessionConfig;
  /** Test-only clock for TOTP codes (ms). */
  totpNow?: () => number;
}

/** A policy for processes that never set passwords (the worker); using it is a programming error. */
const NO_PASSWORDS: PasswordPolicy = {
  isCommon: () => {
    throw new Error('password checks are not available in this process');
  },
};

export function buildDeps(i: { db: Db; security: SecurityConfig; passwords?: PasswordPolicy }): ServiceDeps {
  const ring = keyRingOf(i.security);
  return {
    db: i.db,
    ring,
    hashKey: i.security.HASH_KEY,
    email: { ring, hashKey: i.security.HASH_KEY },
    limiter: createRateLimiter(i.db),
    passwords: i.passwords ?? NO_PASSWORDS,
    appOrigin: i.security.APP_ORIGIN,
    adminOrigin: i.security.ADMIN_ORIGIN,
    supportEmail: i.security.SUPPORT_EMAIL,
  };
}

export function wireServices(i: WireInput): { deps: ServiceDeps; services: Services; authResolver: AuthResolver } {
  const deps = buildDeps(i);
  const sessions = createSessionStore(i.db, i.sessions);
  const admission = createAdmissionService(deps);
  const services: Services = {
    admission,
    applications: createApplicationService(deps),
    auth: createAuthService(deps, sessions, admission),
    staff: createStaffService(deps, sessions, i.totpNow ? { totpNow: i.totpNow } : {}),
    adminApplications: createAdminApplicationService(deps, admission),
  };
  return { deps, services, authResolver: createAuthResolver(i.db, sessions) };
}

export const sessionConfigOf = (c: {
  COOKIE_SECURE: boolean;
  CREATOR_SESSION_IDLE_DAYS: number;
  CREATOR_SESSION_MAX_DAYS: number;
  STAFF_SESSION_IDLE_MINUTES: number;
  STAFF_SESSION_MAX_HOURS: number;
}): SessionConfig => ({
  secureCookies: c.COOKIE_SECURE,
  creator: { idleMinutes: c.CREATOR_SESSION_IDLE_DAYS * 24 * 60, maxMinutes: c.CREATOR_SESSION_MAX_DAYS * 24 * 60 },
  staff: { idleMinutes: c.STAFF_SESSION_IDLE_MINUTES, maxMinutes: c.STAFF_SESSION_MAX_HOURS * 60 },
});
