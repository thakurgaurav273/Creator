import { z } from 'zod';
import {
  FEEDBACK_KIND_CODES,
  ID_CHECKS,
  INTEREST_FEATURES,
  OPPORTUNITY_APPLICATION_STATUSES,
  OWNERSHIP_METHODS,
  PRIVACY_KINDS,
  PRIVACY_STATUSES,
  REPORT_STATUSES,
  SAFETY_ACTIONS,
  SAFETY_CASE_TYPES,
  SAFETY_SEVERITIES,
  SAFETY_STATUSES,
  SAFETY_SUBJECT_TYPES,
} from '../platform-rules';
import { STAFF_ROLES } from '../staff';
import { OpportunityDto } from './platform';

// Admin console APIs added in P7 (FRONTEND_CONTRACT §4.4, §7.3; BUILD_SPEC §3O; ADR-017). Every write is audited;
// permissions are checked on the server. Numbers are real or null ("Unknown means not measured", Q27).

const Timestamp = z.string();
const Limit = z.coerce.number().int().min(1).max(100).default(20);
const Cursor = z.string().max(400).optional();
const Version = z.number().int().min(1);
const page = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() }).meta({ id });
const StaffRef = z.object({ id: z.uuid(), name: z.string() });
const CreatorRef = z.object({ id: z.uuid(), slug: z.string(), displayName: z.string() });
const Reason = (min: number, msg: string) => z.string().trim().min(min, msg).max(1000);
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31.');
const Count = z.number().int();

// ---------------------------------------------------------------------------------------------------------------
// Overview, search, insights, health

export const AdminOverviewQuery = z.object({ range: z.enum(['today', '7', '30', 'all']).default('7') });
export const AdminOverview = z
  .object({
    range: z.enum(['today', '7', '30', 'all']),
    activity: z.object({
      applicationsReceived: Count,
      decisionsMade: Count,
      /** True median in hours from submission to decision; null when there were no decisions. */
      medianHoursToDecision: z.number().nullable(),
      enquiriesReceived: Count,
    }),
    backlog: z.object({
      newApplications: Count,
      underReview: Count,
      awaitingCreatorInfo: Count,
      profileSetupPending: Count,
      profilesToCheck: Count,
      publishedProfiles: Count,
      suspended: Count,
      overdueFollowUps: Count,
    }),
    attention: z.array(
      z.object({ key: z.string(), label: z.string(), count: Count, urgent: z.boolean(), route: z.string() })
    ),
    funnels: z.object({
      applications: z.object({ received: Count, reviewed: Count, approved: Count, published: Count }),
      enquiries: z.object({ received: Count, contacted: Count, qualified: Count, converted: Count }),
    }),
    supplyDemand: z.array(
      z.object({ category: z.string(), publishedCreators: Count, enquiries: Count, gap: z.boolean() })
    ),
    citySupply: z.array(z.object({ city: z.string(), publishedCreators: Count })),
  })
  .meta({ id: 'AdminOverview' });

export const AdminSearchQuery = z.object({ q: z.string().trim().max(100).default('') });
export const AdminSearchResults = z
  .object({
    items: z.array(
      z.object({
        kind: z.enum(['APPLICATION', 'CREATOR', 'ENQUIRY', 'CASE']),
        id: z.uuid(),
        title: z.string(),
        subtitle: z.string().nullable(),
        route: z.string(),
      })
    ),
  })
  .meta({ id: 'AdminSearchResults' });

export const AdminInsights = z
  .object({
    supplyDemand: z.array(
      z.object({
        category: z.string(),
        publishedCreators: Count,
        enquiries: Count,
        /** Approved ÷ decided applications in this category; null with no decisions. */
        approvalRate: z.number().nullable(),
        recruitHere: z.boolean(),
      })
    ),
    backlogAge: z.object({ under24h: Count, from24to48h: Count, over48h: Count }),
  })
  .meta({ id: 'AdminInsights' });

export const AdminHealth = z
  .object({
    checkedAt: Timestamp,
    checks: z.array(
      z.object({ name: z.string(), status: z.enum(['OK', 'DEGRADED', 'DOWN', 'UNKNOWN']), detail: z.string() })
    ),
  })
  .meta({ id: 'AdminHealth' });

// ---------------------------------------------------------------------------------------------------------------
// Creators

export const ADMIN_CREATOR_FILTERS = [
  'all',
  'published',
  'in_review',
  'setup_pending',
  'featured',
  'suspended',
] as const;
export const AdminCreatorListQuery = z.object({
  filter: z.enum(ADMIN_CREATOR_FILTERS).default('all'),
  q: z.string().trim().max(100).optional(),
  limit: Limit,
  cursor: Cursor,
});
export const AdminCreatorSummary = z
  .object({
    id: z.uuid(),
    displayName: z.string(),
    slug: z.string(),
    category: z.string().nullable(),
    city: z.string().nullable(),
    profileStatus: z.string(),
    edited: z.boolean(),
    accountStatus: z.string(),
    /** Social links with a recorded ownership check, out of all links. */
    ownershipChecked: z.object({ checked: Count, total: Count }),
    featured: z.boolean(),
    foundingBadge: z.boolean(),
    joinedAt: Timestamp,
  })
  .meta({ id: 'AdminCreatorSummary' });
export const AdminCreatorPage = page(AdminCreatorSummary, 'AdminCreatorPage');
export const AdminCreatorDetail = AdminCreatorSummary.extend({
  email: z.string(),
  emailConfirmedAt: Timestamp.nullable(),
  publicUrl: z.string(),
  reviewedAt: Timestamp.nullable(),
  publishedAt: Timestamp.nullable(),
  foundingBadgeAt: Timestamp.nullable(),
  hiddenReason: z.string().nullable(),
  version: z.number().int(),
  suspension: z.object({ at: Timestamp, by: StaffRef.nullable(), reason: z.string().nullable() }).nullable(),
  socials: z.array(
    z.object({
      id: z.uuid(),
      platform: z.string(),
      handle: z.string().nullable(),
      url: z.string(),
      ownershipStatus: z.enum(['ADDED_BY_CREATOR', 'OWNERSHIP_CHECKED']),
      ownershipMethod: z.enum(OWNERSHIP_METHODS).nullable(),
      ownershipNote: z.string().nullable(),
      checkedBy: StaffRef.nullable(),
      checkedAt: Timestamp.nullable(),
    })
  ),
  application: z
    .object({
      id: z.uuid(),
      reference: z.string(),
      state: z.string(),
      submittedAt: Timestamp,
      decidedAt: Timestamp.nullable(),
      decidedBy: StaffRef.nullable(),
    })
    .nullable(),
  notes: z.array(z.object({ id: z.uuid(), body: z.string(), author: StaffRef.nullable(), at: Timestamp })),
  history: z.array(
    z.object({ action: z.string(), by: z.string().nullable(), detail: z.string().nullable(), at: Timestamp })
  ),
}).meta({ id: 'AdminCreatorDetail' });

export const FoundingBadgeRequest = z
  .object({ granted: z.boolean(), reason: Reason(3, 'Add a reason.') })
  .meta({ id: 'FoundingBadgeRequest' });
export const SuspendRequest = z.object({ reason: Reason(3, 'Add a reason.') }).meta({ id: 'SuspendRequest' });
export const ReinstateRequest = z.object({ reason: Reason(3, 'Add a reason.') }).meta({ id: 'ReinstateRequest' });
export const CreatorNoteRequest = z
  .object({ body: z.string().trim().min(1, 'Write a note.').max(2000) })
  .meta({ id: 'CreatorNoteRequest' });
export const OwnershipCheckRequest = z
  .object({
    method: z.enum(OWNERSHIP_METHODS),
    note: z.string().trim().min(5, 'Describe the proof you saw (at least 5 characters).').max(300),
  })
  .meta({ id: 'OwnershipCheckRequest' });
export const ProfileHideRequest = z
  .object({ version: Version, reason: Reason(10, 'Tell the creator why (at least 10 characters).') })
  .meta({ id: 'ProfileHideRequest' });
export const ProfileRestoreRequest = z
  .object({ version: Version, reason: Reason(3, 'Add a reason.') })
  .meta({ id: 'ProfileRestoreRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Trust and safety

export const AdminReportListQuery = z.object({
  status: z.enum(REPORT_STATUSES).optional(),
  targetType: z.enum(['CREATOR', 'BRAND_ENQUIRY', 'CONNECTION_REQUEST', 'COLLAB_REQUEST']).optional(),
  limit: Limit,
  cursor: Cursor,
});
export const AdminReport = z
  .object({
    id: z.uuid(),
    targetType: z.string(),
    targetId: z.uuid(),
    targetLabel: z.string(),
    reason: z.string(),
    reasonLabel: z.string(),
    details: z.string().nullable(),
    status: z.enum(REPORT_STATUSES),
    reporter: z.string(),
    createdAt: Timestamp,
    case: z.object({ id: z.uuid(), reference: z.string() }).nullable(),
    resolutionNote: z.string().nullable(),
  })
  .meta({ id: 'AdminReport' });
export const AdminReportPage = page(AdminReport, 'AdminReportPage');
export const ReportDismissRequest = z.object({ note: Reason(3, 'Add a note.') }).meta({ id: 'ReportDismissRequest' });

export const SafetyCaseListQuery = z.object({
  filter: z.enum(['open', 'closed', 'all']).default('open'),
  limit: Limit,
  cursor: Cursor,
});
const Evidence = z.string().trim().min(1).max(500);
export const SafetyCaseCreateRequest = z
  .object({
    type: z.enum(SAFETY_CASE_TYPES),
    severity: z.enum(SAFETY_SEVERITIES).default('MEDIUM'),
    subjectType: z.enum(SAFETY_SUBJECT_TYPES),
    subjectId: z.uuid().optional(),
    /** Required for OTHER; for a creator or an enquiry it is filled from the record. */
    subjectLabel: z.string().trim().min(1, 'Add a subject.').max(200).optional(),
    reporterLabel: z.string().trim().max(200).optional(),
    evidence: z.array(Evidence).max(50).default([]),
    reportIds: z.array(z.uuid()).max(50).default([]),
  })
  .refine((v) => (v.subjectType === 'OTHER') === (v.subjectId === undefined), {
    path: ['subjectId'],
    message: 'Pick the creator or enquiry this case is about.',
  })
  .refine((v) => v.subjectType !== 'OTHER' || !!v.subjectLabel, { path: ['subjectLabel'], message: 'Add a subject.' })
  .meta({ id: 'SafetyCaseCreateRequest' });
export const SafetyCaseSummary = z
  .object({
    id: z.uuid(),
    reference: z.string(),
    type: z.enum(SAFETY_CASE_TYPES),
    typeLabel: z.string(),
    severity: z.enum(SAFETY_SEVERITIES),
    status: z.enum(SAFETY_STATUSES),
    statusLabel: z.string(),
    subject: z.object({ type: z.enum(SAFETY_SUBJECT_TYPES), id: z.uuid().nullable(), label: z.string() }),
    reporter: z.string().nullable(),
    owner: StaffRef.nullable(),
    openedAt: Timestamp,
    version: z.number().int(),
  })
  .meta({ id: 'SafetyCaseSummary' });
export const SafetyCasePage = page(SafetyCaseSummary, 'SafetyCasePage');
export const SafetyCaseDetail = SafetyCaseSummary.extend({
  evidence: z.array(z.string()),
  reports: z.array(AdminReport),
  decision: z
    .object({
      action: z.enum(SAFETY_ACTIONS),
      actionLabel: z.string(),
      reason: z.string(),
      by: StaffRef.nullable(),
      at: Timestamp,
      contentId: z.uuid().nullable(),
    })
    .nullable(),
  allowedStatuses: z.array(z.enum(SAFETY_STATUSES)),
  canDecide: z.boolean(),
}).meta({ id: 'SafetyCaseDetail' });
export const SafetyCasePatch = z
  .object({
    version: Version,
    ownerId: z.uuid().nullable().optional(),
    status: z.enum(SAFETY_STATUSES).optional(),
    severity: z.enum(SAFETY_SEVERITIES).optional(),
    addEvidence: z.array(Evidence).max(20).optional(),
  })
  .meta({ id: 'SafetyCasePatchRequest' });
export const SafetyDecisionRequest = z
  .object({
    version: Version,
    action: z.enum(SAFETY_ACTIONS),
    reason: Reason(10, 'Record the reason (at least 10 characters).'),
    /** REMOVE_CONTENT: the portfolio item to take down (it becomes private). */
    portfolioItemId: z.uuid().optional(),
  })
  .refine((v) => v.action !== 'REMOVE_CONTENT' || !!v.portfolioItemId, {
    path: ['portfolioItemId'],
    message: 'Choose the piece of work to remove.',
  })
  .meta({ id: 'SafetyDecisionRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Privacy requests

export const AdminPrivacyListQuery = z.object({
  filter: z.enum(['open', 'closed', 'all']).default('open'),
  limit: Limit,
  cursor: Cursor,
});
export const AdminPrivacyRequest = z
  .object({
    id: z.uuid(),
    reference: z.string(),
    kind: z.enum(PRIVACY_KINDS),
    kindLabel: z.string(),
    from: z.string(),
    receivedAt: Timestamp,
    idCheck: z.enum(ID_CHECKS),
    idCheckLabel: z.string(),
    owner: StaffRef.nullable(),
    /** Internal working target (received + N days), not a legal deadline. */
    internalTarget: z.string(),
    status: z.enum(PRIVACY_STATUSES),
    statusLabel: z.string(),
    details: z.string().nullable(),
    holdReason: z.string().nullable(),
    resolution: z.string().nullable(),
    scheduledFor: Timestamp.nullable(),
    completedAt: Timestamp.nullable(),
    version: z.number().int(),
  })
  .meta({ id: 'AdminPrivacyRequest' });
export const AdminPrivacyPage = page(AdminPrivacyRequest, 'AdminPrivacyPage');
export const AdminPrivacyPatch = z
  .object({
    version: Version,
    idCheck: z.enum(ID_CHECKS).optional(),
    ownerId: z.uuid().nullable().optional(),
    status: z.enum(PRIVACY_STATUSES).optional(),
    holdReason: z.string().trim().min(3).max(1000).optional(),
    resolution: z.string().trim().min(3).max(2000).optional(),
  })
  .meta({ id: 'AdminPrivacyPatchRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Emails, audit

export const AdminEmailLogQuery = z.object({
  filter: z.enum(['all', 'problems', 'sent', 'skipped', 'queued']).default('all'),
  limit: Limit,
  cursor: Cursor,
});
export const AdminEmailLogEntry = z
  .object({
    id: z.uuid(),
    template: z.string(),
    version: z.number().int(),
    to: z.string(),
    related: z.object({ type: z.string(), id: z.string() }).nullable(),
    status: z.enum(['QUEUED', 'SENT', 'FAILED', 'BOUNCED', 'COMPLAINED', 'SKIPPED']),
    attempts: z.number().int(),
    error: z.string().nullable(),
    createdAt: Timestamp,
    sentAt: Timestamp.nullable(),
  })
  .meta({ id: 'AdminEmailLogEntry' });
export const AdminEmailLogPage = page(AdminEmailLogEntry, 'AdminEmailLogPage');
export const AdminEmailTemplateList = z
  .object({ items: z.array(z.object({ key: z.string(), version: z.number().int(), subject: z.string() })) })
  .meta({ id: 'AdminEmailTemplateList' });
export const AdminEmailPreview = z
  .object({ key: z.string(), version: z.number().int(), subject: z.string(), text: z.string(), html: z.string() })
  .meta({ id: 'AdminEmailPreview' });
export const AdminEmailQueued = z
  .object({ emailLogId: z.uuid(), status: z.literal('QUEUED') })
  .meta({ id: 'AdminEmailQueued' });

export const AUDIT_CATEGORIES = [
  'AUTH',
  'DECISIONS',
  'ENQUIRIES',
  'PRIVACY',
  'SETTINGS',
  'EXPORTS',
  'TEAM',
  'PROFILES',
  'MONEY',
] as const;
export const AdminAuditQuery = z.object({
  category: z.enum(AUDIT_CATEGORIES).optional(),
  q: z.string().trim().max(100).optional(),
  limit: Limit,
  cursor: Cursor,
});
export const AdminAuditEntry = z
  .object({
    /** Sequential id (the log is append-only). */
    id: z.string(),
    at: Timestamp,
    actor: z.object({ type: z.string(), id: z.uuid().nullable(), name: z.string().nullable() }),
    category: z.enum(AUDIT_CATEGORIES),
    action: z.string(),
    subject: z.object({ type: z.string(), id: z.string() }).nullable(),
    details: z.record(z.string(), z.unknown()),
    /** Pseudonymised network (first 8 hex characters of the IP pseudonym). */
    network: z.string().nullable(),
  })
  .meta({ id: 'AdminAuditEntry' });
export const AdminAuditPage = page(AdminAuditEntry, 'AdminAuditPage');

// ---------------------------------------------------------------------------------------------------------------
// Team

export const AdminStaffMember = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    roles: z.array(z.enum(STAFF_ROLES)),
    mfaEnabled: z.boolean(),
    status: z.enum(['INVITED', 'ACTIVE', 'SUSPENDED']),
    lastSignInAt: Timestamp.nullable(),
    activeSessions: Count,
  })
  .meta({ id: 'AdminStaffMember' });
export const AdminStaffList = z.object({ items: z.array(AdminStaffMember) }).meta({ id: 'AdminStaffList' });
export const StaffInviteRequest = z
  .object({
    name: z.string().trim().min(2, 'Add their name.').max(100),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Add a valid email.')
      .max(254),
    roles: z.array(z.enum(STAFF_ROLES)).min(1, 'Choose at least one role.').max(STAFF_ROLES.length),
  })
  .meta({ id: 'StaffInviteRequest' });
export const StaffInviteResponse = z
  .object({ id: z.uuid(), email: z.string(), inviteEmailQueued: z.literal(true) })
  .meta({ id: 'StaffInviteResponse' });
export const StaffPatchRequest = z
  .object({
    roles: z.array(z.enum(STAFF_ROLES)).min(1).max(STAFF_ROLES.length).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    reason: Reason(3, 'Add a reason.'),
  })
  .meta({ id: 'StaffPatchRequest' });
export const AdminStaffSessions = z
  .object({
    items: z.array(
      z.object({
        id: z.uuid(),
        current: z.boolean(),
        createdAt: Timestamp,
        lastSeenAt: Timestamp,
        userAgent: z.string().nullable(),
      })
    ),
  })
  .meta({ id: 'AdminStaffSessions' });
export const RevokedCount = z.object({ revoked: Count }).meta({ id: 'RevokedCount' });
export const AdminLoginEvents = z
  .object({
    items: z.array(
      z.object({
        who: z.string(),
        at: Timestamp,
        success: z.boolean(),
        step: z.enum(['PASSWORD', 'MFA', 'INVITE']),
        reason: z.string().nullable(),
        device: z.string().nullable(),
      })
    ),
  })
  .meta({ id: 'AdminLoginEvents' });

// ---------------------------------------------------------------------------------------------------------------
// Settings

const OptionRow = z.object({
  id: z.uuid(),
  slug: z.string(),
  label: z.string(),
  active: z.boolean(),
  sortOrder: Count,
});
export const AdminCategoryList = z
  .object({ items: z.array(OptionRow.extend({ subcategories: z.array(OptionRow) })) })
  .meta({ id: 'AdminCategoryList' });
const Label = z.string().trim().min(2, 'Use at least 2 characters.').max(60);
export const OptionCreateRequest = z.object({ label: Label }).meta({ id: 'OptionCreateRequest' });
export const OptionPatchRequest = z
  .object({
    label: Label.optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .meta({ id: 'OptionPatchRequest' });
export const AdminLocationList = z
  .object({
    items: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        slug: z.string(),
        state: z.string(),
        shownInForms: z.boolean(),
        active: z.boolean(),
      })
    ),
  })
  .meta({ id: 'AdminLocationList' });
export const LocationPatchRequest = z.object({ shownInForms: z.boolean() }).meta({ id: 'LocationPatchRequest' });
export const AdminRubric = z
  .object({ items: z.array(z.object({ key: z.string(), label: z.string() })) })
  .meta({ id: 'AdminRubric' });
export const RubricPutRequest = z
  .object({
    items: z
      .array(
        z.object({
          key: z
            .string()
            .regex(/^[a-z][a-z0-9_]*$/)
            .max(40)
            .optional(),
          label: z.string().trim().min(3).max(200),
        })
      )
      .min(1, 'Keep at least one checklist item.')
      .max(20),
  })
  .meta({ id: 'RubricPutRequest' });
export const AdminMessageTemplates = z
  .object({
    items: z.array(
      z.object({ kind: z.enum(['REJECTION', 'INFO_REQUEST']), key: z.string(), label: z.string(), body: z.string() })
    ),
  })
  .meta({ id: 'AdminMessageTemplates' });
export const MessageTemplatePut = z
  .object({ label: z.string().trim().min(1).max(80).optional(), body: z.string().trim().max(2000) })
  .meta({ id: 'MessageTemplatePutRequest' });
export const AdminGuidelines = z
  .object({ text: z.string(), version: z.number().int(), updatedAt: Timestamp })
  .meta({ id: 'AdminGuidelines' });
export const GuidelinesPut = z
  .object({
    text: z.string().trim().min(20, 'Write the guidelines (at least 20 characters).').max(10000),
    version: Version,
  })
  .meta({ id: 'GuidelinesPutRequest' });
export const PlatformRules = z
  .object({
    profileReview: z.boolean(),
    /** Always on (Q28); shown locked. */
    ageCheck: z.literal(true),
    resubmitCooldownDays: Count,
    deletionGraceDays: Count,
    exportLinkDays: Count,
    privacyTargetDays: Count,
    version: z.number().int(),
  })
  .meta({ id: 'PlatformRules' });
export const PlatformRulesPatch = z
  .object({
    version: Version,
    reason: Reason(3, 'Add a reason for the change.'),
    profileReview: z.boolean().optional(),
    resubmitCooldownDays: z.number().int().min(0).max(365).optional(),
    deletionGraceDays: z.number().int().min(0).max(90).optional(),
    exportLinkDays: z.number().int().min(1).max(30).optional(),
    privacyTargetDays: z.number().int().min(1).max(90).optional(),
  })
  .meta({ id: 'PlatformRulesPatchRequest' });
export const NetworkSettingsDto = z
  .object({
    connectionRequestsPerDay: Count,
    collabRequestsPerDay: Count,
    declineCooldownDays: Count,
    collabRequestExpiryDays: Count,
    version: z.number().int(),
  })
  .meta({ id: 'NetworkSettings' });
export const NetworkSettingsPatch = z
  .object({
    version: Version,
    reason: Reason(3, 'Add a reason for the change.'),
    connectionRequestsPerDay: z.number().int().min(1).max(1000).optional(),
    collabRequestsPerDay: z.number().int().min(1).max(1000).optional(),
    declineCooldownDays: z.number().int().min(0).max(365).optional(),
    collabRequestExpiryDays: z.number().int().min(1).max(365).optional(),
  })
  .meta({ id: 'NetworkSettingsPatchRequest' });
export const RetentionPolicy = z
  .object({ note: z.string(), items: z.array(z.object({ record: z.string(), period: z.string() })) })
  .meta({ id: 'RetentionPolicy' });

export const AdminFeatureFlag = z
  .object({
    key: z.string(),
    kind: z.enum(['KILL_SWITCH', 'FEATURE']),
    description: z.string(),
    enabled: z.boolean(),
    userIds: z.array(z.uuid()),
    version: z.number().int(),
    updatedAt: Timestamp,
    updatedBy: StaffRef.nullable(),
  })
  .meta({ id: 'AdminFeatureFlag' });
export const AdminFeatureFlagList = z.object({ items: z.array(AdminFeatureFlag) }).meta({ id: 'AdminFeatureFlagList' });
export const FeatureFlagPatch = z
  .object({
    version: Version,
    enabled: z.boolean(),
    /** FEATURE flags only: users who get it while it is off for everyone. */
    userIds: z.array(z.uuid()).max(500).optional(),
    reason: Reason(3, 'Add a reason for the change.'),
  })
  .meta({ id: 'FeatureFlagPatchRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Opportunities (API only, Q35)

const PaiseOrNull = z.number().int().min(0).max(100_000_000_000).nullable();
const OpportunityFields = {
  brandDisplayName: z.string().trim().min(1, 'Add the brand name.').max(120),
  title: z.string().trim().min(3, 'Add a title.').max(140),
  description: z.string().trim().min(20, 'Describe the opportunity (at least 20 characters).').max(5000),
  categorySlugs: z.array(z.string().max(60)).max(18),
  cities: z.array(z.string().trim().min(1).max(80)).max(20),
  formatSlugs: z.array(z.string().max(60)).max(20),
  budgetMinPaise: PaiseOrNull,
  budgetMaxPaise: PaiseOrNull,
  applyBy: DateOnly,
};
const budgetOrder = (v: { budgetMinPaise?: number | null; budgetMaxPaise?: number | null }) =>
  v.budgetMinPaise == null || v.budgetMaxPaise == null || v.budgetMinPaise <= v.budgetMaxPaise;
export const AdminOpportunityCreate = z
  .object({
    ...OpportunityFields,
    categorySlugs: OpportunityFields.categorySlugs.default([]),
    cities: OpportunityFields.cities.default([]),
    formatSlugs: OpportunityFields.formatSlugs.default([]),
    budgetMinPaise: PaiseOrNull.default(null),
    budgetMaxPaise: PaiseOrNull.default(null),
  })
  .refine(budgetOrder, { path: ['budgetMaxPaise'], message: 'The maximum must be at least the minimum.' })
  .meta({ id: 'AdminOpportunityCreateRequest' });
export const AdminOpportunityPatch = z
  .object({
    version: Version,
    brandDisplayName: OpportunityFields.brandDisplayName.optional(),
    title: OpportunityFields.title.optional(),
    description: OpportunityFields.description.optional(),
    categorySlugs: OpportunityFields.categorySlugs.optional(),
    cities: OpportunityFields.cities.optional(),
    formatSlugs: OpportunityFields.formatSlugs.optional(),
    budgetMinPaise: PaiseOrNull.optional(),
    budgetMaxPaise: PaiseOrNull.optional(),
    applyBy: DateOnly.optional(),
  })
  .meta({ id: 'AdminOpportunityPatchRequest' });
export const AdminOpportunity = OpportunityDto.omit({ myApplication: true })
  .extend({
    applications: Count,
    createdBy: StaffRef.nullable(),
    closedAt: Timestamp.nullable(),
    version: z.number().int(),
  })
  .meta({ id: 'AdminOpportunity' });
export const AdminOpportunityPage = page(AdminOpportunity, 'AdminOpportunityPage');
export const AdminOpportunityListQuery = z.object({
  status: z.enum(['DRAFT', 'OPEN', 'CLOSED']).optional(),
  limit: Limit,
  cursor: Cursor,
});
export const AdminOpportunityApplications = z
  .object({
    items: z.array(
      z.object({
        id: z.uuid(),
        creator: CreatorRef,
        pitch: z.string(),
        status: z.enum(OPPORTUNITY_APPLICATION_STATUSES),
        statusLabel: z.string(),
        submittedAt: Timestamp,
      })
    ),
  })
  .meta({ id: 'AdminOpportunityApplications' });
export const OpportunityApplicationStatusRequest = z
  .object({ status: z.enum(['SUBMITTED', 'SHORTLISTED', 'NOT_SELECTED']) })
  .meta({ id: 'OpportunityApplicationStatusRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Inboxes: feedback, setup calls, feature interest (API only, no admin UI yet)

export const AdminInboxQuery = z.object({ limit: Limit, cursor: Cursor });
export const AdminFeedbackPage = page(
  z.object({
    id: z.uuid(),
    kind: z.enum(FEEDBACK_KIND_CODES),
    kindLabel: z.string(),
    message: z.string(),
    contactOk: z.boolean(),
    /** Only when the creator agreed to be contacted. */
    email: z.string().nullable(),
    creator: CreatorRef.nullable(),
    route: z.string().nullable(),
    appVersion: z.string().nullable(),
    userAgent: z.string().nullable(),
    createdAt: Timestamp,
  }),
  'AdminFeedbackPage'
);
export const AdminSetupCallPage = page(
  z.object({
    id: z.uuid(),
    creator: CreatorRef,
    mode: z.string(),
    time: z.string(),
    phone: z.string(),
    note: z.string().nullable(),
    status: z.string(),
    createdAt: Timestamp,
  }),
  'AdminSetupCallPage'
);
export const AdminFeatureInterest = z
  .object({
    items: z.array(
      z.object({
        feature: z.enum(INTEREST_FEATURES),
        count: Count,
        options: z.array(z.object({ option: z.string(), count: Count })),
        notes: z.array(z.object({ creator: CreatorRef, note: z.string(), at: Timestamp })),
      })
    ),
  })
  .meta({ id: 'AdminFeatureInterest' });
