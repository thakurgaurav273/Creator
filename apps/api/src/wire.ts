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
import type { ObjectStorage } from './lib/storage';
import { createAdminProfileService } from './modules/admin-profiles/service';
import { createMediaService } from './modules/media/service';
import { mediaLinks } from './modules/media/urls';
import { createPresenceService } from './modules/presence/service';
import { createProfileService } from './modules/profiles/service';
import { createPublicService, type PublicDeps } from './modules/public/service';
import { createInvoiceService } from './modules/money/invoices';
import { createExpenseService, createPaymentDetailsService, createReminderService } from './modules/money/records';
import { createMoneySummaryService } from './modules/money/summary';
import { createDirectoryService } from './modules/network/directory';
import { createNetworkService } from './modules/network/service';
import { createLeadService } from './modules/leads/service';
import { createNotificationService } from './modules/notifications/service';
import { createFlagService } from './modules/platform/flags';
import { createAccountService } from './modules/account/service';
import { createPrivacyService } from './modules/privacy/service';
import { createOpportunityService } from './modules/opportunities/service';
import { createAdminCreatorService } from './modules/admin-ops/creators';
import { createOpsService } from './modules/admin-ops/ops';
import { createSafetyService } from './modules/admin-ops/safety';
import { createSettingsService } from './modules/admin-ops/settings';
import { createInviteService } from './modules/invites/service';
import { createTeamService } from './modules/admin-ops/team';
import { createBrandService } from './modules/workspace/brands';
import { createCollaborationService } from './modules/workspace/collaborations';
import { createCaptcha } from './lib/captcha';
import { createDealService } from './modules/workspace/deals';
import { createPlannerService } from './modules/workspace/planner';
import { createTaskService } from './modules/workspace/tasks';

// Builds the services once per process (server, worker, CLIs, tests) from config and a database handle.

export interface WireInput {
  db: Db;
  security: SecurityConfig;
  passwords: PasswordPolicy;
  sessions: SessionConfig;
  /** Test-only clock for TOTP codes (ms). */
  totpNow?: () => number;
  /** Object storage for uploads; null when not configured (uploads then answer STORAGE_UNAVAILABLE). */
  storage: ObjectStorage | null;
  /** SSR profile pages: the web app's index.html to inject into. */
  pages?: PublicDeps;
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
    captcha: createCaptcha(i.security.TURNSTILE_SECRET_KEY),
  };
}

export function wireServices(i: WireInput): { deps: ServiceDeps; services: Services; authResolver: AuthResolver } {
  const deps = buildDeps(i);
  const sessions = createSessionStore(i.db, i.sessions);
  const admission = createAdmissionService(deps);
  // Image URLs are on the app origin; nginx sends /api to the API (ADR-013).
  const links = mediaLinks(deps.appOrigin, deps.hashKey);
  const presence = createPresenceService(deps, links);
  const flags = createFlagService(i.db);
  const staff = createStaffService(deps, sessions, i.totpNow ? { totpNow: i.totpNow } : {});
  const services: Services = {
    emailEvents: { db: i.db, hashKey: deps.hashKey, webhookSecret: i.security.RESEND_WEBHOOK_SECRET },
    admission,
    applications: createApplicationService(deps),
    auth: createAuthService(deps, sessions, admission),
    staff,
    adminApplications: createAdminApplicationService(deps, admission),
    profiles: createProfileService(deps, links),
    presence,
    media: createMediaService(deps, i.storage, links),
    public: createPublicService(deps, links, i.pages ?? {}),
    adminProfiles: createAdminProfileService(deps, links),
    workspace: {
      tasks: createTaskService(deps),
      brands: createBrandService(deps),
      deals: createDealService(deps),
      collaborations: createCollaborationService(deps),
      planner: createPlannerService(deps, () => presence),
    },
    money: {
      invoices: createInvoiceService(deps),
      expenses: createExpenseService(deps),
      reminders: createReminderService(deps),
      summary: createMoneySummaryService(deps),
      paymentDetails: createPaymentDetailsService(deps),
    },
    network: {
      directory: createDirectoryService(deps, links),
      network: createNetworkService(deps, links, flags),
      limiter: deps.limiter,
      flags,
    },
    flags,
    notifications: createNotificationService(deps),
    leads: createLeadService(deps, flags),
    account: createAccountService(deps, flags),
    privacy: createPrivacyService(deps, i.storage),
    opportunities: createOpportunityService(deps, flags),
    adminOps: {
      creators: createAdminCreatorService(deps),
      safety: createSafetyService(deps),
      ops: createOpsService(deps),
      team: createTeamService(deps, staff),
      settings: createSettingsService(deps),
      invites: createInviteService(deps),
      flags,
    },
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
