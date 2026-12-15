import { z } from 'zod';
import {
  AUTOMATION_OPTIONS,
  FEEDBACK_KIND_CODES,
  FLAG_KEYS,
  INTEREST_FEATURES,
  NOTIFICATION_TYPE_CODES,
  OPPORTUNITY_APPLICATION_STATUSES,
  OPPORTUNITY_STATUSES,
  PRIVACY_KINDS,
  PRIVACY_STATUSES,
} from '../platform-rules';

// Creator-side platform endpoints (BUILD_SPEC §8 Notifications, Settings/privacy, Opportunities; FRONTEND_CONTRACT
// §7.2; ADR-017). Everything here belongs to the signed-in creator only.

const Limit = z.coerce.number().int().min(1).max(100).default(20);
const Cursor = z.string().max(400).optional();
const Timestamp = z.string();
const page = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() }).meta({ id });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .transform((v) => v || null)
    .nullable()
    .optional();

// ---------------------------------------------------------------------------------------------------------------
// Notifications

export const NotificationDto = z
  .object({
    id: z.uuid(),
    type: z.enum(NOTIFICATION_TYPE_CODES),
    typeLabel: z.string(),
    title: z.string(),
    body: z.string().nullable(),
    /** A workspace route, e.g. /app/deals?inbox=<id>. */
    link: z.string().nullable(),
    read: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Notification' });
export const NotificationPage = page(NotificationDto, 'NotificationPage');
export const NotificationListQuery = z.object({
  filter: z.enum(['all', 'unread']).default('all'),
  limit: Limit,
  cursor: Cursor,
});
export const UnreadCount = z.object({ count: z.number().int().min(0) }).meta({ id: 'UnreadCount' });
export const ReadAllResponse = z.object({ marked: z.number().int().min(0) }).meta({ id: 'ReadAllResponse' });

export const NotificationPreference = z
  .object({ type: z.enum(NOTIFICATION_TYPE_CODES), label: z.string(), inApp: z.boolean(), email: z.boolean() })
  .meta({ id: 'NotificationPreference' });
export const NotificationPreferences = z
  .object({ items: z.array(NotificationPreference) })
  .meta({ id: 'NotificationPreferences' });
export const NotificationPreferencesPut = z
  .object({
    items: z
      .array(z.object({ type: z.enum(NOTIFICATION_TYPE_CODES), inApp: z.boolean(), email: z.boolean() }))
      .min(1)
      .max(NOTIFICATION_TYPE_CODES.length)
      .refine((a) => new Set(a.map((i) => i.type)).size === a.length, 'Each type at most once.'),
  })
  .meta({ id: 'NotificationPreferencesPutRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Settings › Account (profile fields stay on PATCH /me/profile, invoicing on PUT /me/payment-details)

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const SettingsDto = z
  .object({
    email: z.string(),
    emailConfirmed: z.boolean(),
    displayName: z.string().nullable(),
    fullName: z.string().nullable(),
    slug: z.string().nullable(),
    /** The creator's own phone, shown only to them. */
    phone: z.string().nullable(),
    timezone: z.string(),
    /** Display currency. Only INR at launch. */
    currency: z.literal('INR'),
    followUpDays: z.number().int(),
    payWithinDays: z.number().int(),
    invoicePrefix: z.string(),
    gstRegistered: z.boolean(),
  })
  .meta({ id: 'Settings' });
export const SettingsPatch = z
  .object({
    timezone: z.string().max(64).refine(isTimeZone, 'Choose a valid time zone.').optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{7,20}$/, 'Add a valid phone number.')
      .transform((v) => v.replace(/[^0-9+]/g, ''))
      .nullable()
      .optional(),
    followUpDays: z.number().int().min(1, 'Use 1 to 30 days.').max(30, 'Use 1 to 30 days.').optional(),
    currency: z.literal('INR').optional(),
  })
  .meta({ id: 'SettingsPatchRequest' });

export const SessionDto = z
  .object({
    id: z.uuid(),
    current: z.boolean(),
    createdAt: Timestamp,
    lastSeenAt: Timestamp,
    expiresAt: Timestamp,
    userAgent: z.string().nullable(),
  })
  .meta({ id: 'Session' });
export const SessionList = z.object({ items: z.array(SessionDto) }).meta({ id: 'SessionList' });

export const ConsentDto = z
  .object({
    id: z.uuid(),
    purpose: z.enum(['APPLICATION_PRIVACY', 'AGE_18_PLUS', 'PROFILE_PUBLICATION', 'PRIVACY_POLICY']),
    policyVersion: z.string(),
    grantedAt: Timestamp,
    withdrawnAt: Timestamp.nullable(),
  })
  .meta({ id: 'Consent' });
export const ConsentList = z
  .object({
    items: z.array(ConsentDto),
    /** The current privacy policy and whether this account has accepted it (D10). */
    currentPolicy: z.object({ version: z.string(), accepted: z.boolean() }),
  })
  .meta({ id: 'ConsentList' });
export const ConsentAcceptRequest = z
  .object({ policyVersion: z.string().min(1).max(40) })
  .meta({ id: 'ConsentAcceptRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Your data (privacy requests)

export const PrivacyRequestDto = z
  .object({
    id: z.uuid(),
    reference: z.string(),
    kind: z.enum(PRIVACY_KINDS),
    kindLabel: z.string(),
    status: z.enum(PRIVACY_STATUSES),
    statusLabel: z.string(),
    details: z.string().nullable(),
    createdAt: Timestamp,
    /** Deletion: when the account will be deleted unless the request is cancelled first. */
    scheduledFor: Timestamp.nullable(),
    completedAt: Timestamp.nullable(),
    /** Export: the zip, while it lasts (GET /me/privacy/requests/{id}/download). */
    download: z.object({ bytes: z.number().int(), expiresAt: Timestamp }).nullable(),
  })
  .meta({ id: 'PrivacyRequest' });
export const PrivacyRequestList = z.object({ items: z.array(PrivacyRequestDto) }).meta({ id: 'PrivacyRequestList' });
export const PrivacyDeleteRequest = z
  .object({
    password: z.string().min(1, 'Enter your password.').max(200),
    confirm: z.literal(true, { error: 'Confirm that you want your account and data deleted.' }),
  })
  .meta({ id: 'PrivacyDeleteRequest' });
export const PrivacyCorrectionRequest = z
  .object({
    details: z
      .string()
      .trim()
      .min(10, 'Tell us what needs correcting (at least 10 characters).')
      .max(2000, 'Use at most 2000 characters.'),
  })
  .meta({ id: 'PrivacyCorrectionRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Feedback, notify me, flags

export const FeedbackRequest = z
  .object({
    kind: z.enum(FEEDBACK_KIND_CODES).default('IDEA'),
    message: z.string().trim().min(5, 'Write a few words so we understand.').max(1500, 'Use at most 1500 characters.'),
    contactOk: z.boolean().default(true),
    route: optionalText(200),
    appVersion: optionalText(40),
    userAgent: optionalText(300),
  })
  .meta({ id: 'FeedbackRequest' });
export const FeedbackResponse = z.object({ id: z.uuid(), createdAt: Timestamp }).meta({ id: 'FeedbackResponse' });

export const FeatureInterestRequest = z
  .object({
    feature: z.enum(INTEREST_FEATURES),
    options: z.array(z.enum(AUTOMATION_OPTIONS)).max(AUTOMATION_OPTIONS.length).default([]),
    note: optionalText(500),
  })
  .refine((v) => v.feature === 'INSTAGRAM_AUTOMATIONS' || v.options.length === 0, {
    path: ['options'],
    message: 'Options are only for Instagram automations.',
  })
  .meta({ id: 'FeatureInterestRequest' });
export const FeatureInterestDto = z
  .object({
    feature: z.enum(INTEREST_FEATURES),
    options: z.array(z.string()),
    note: z.string().nullable(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'FeatureInterest' });
export const FeatureInterestList = z.object({ items: z.array(FeatureInterestDto) }).meta({ id: 'FeatureInterestList' });

export const MeFeatureFlags = z
  .object({ flags: z.record(z.enum(FLAG_KEYS as [string, ...string[]]), z.boolean()) })
  .meta({ id: 'MeFeatureFlags' });

export const NavCounts = z
  .object({
    /** Open tasks due today or earlier (in the creator's time zone). */
    dueTasks: z.number().int(),
    newEnquiries: z.number().int(),
    incomingConnections: z.number().int(),
    pendingCollabRequests: z.number().int(),
    unreadNotifications: z.number().int(),
  })
  .meta({ id: 'NavCounts' });

export const ME_SEARCH_KINDS = ['ENQUIRY', 'CREATOR', 'BRAND', 'DEAL', 'COLLABORATION', 'CONTENT', 'INVOICE'] as const;
export const MeSearchQuery = z.object({ q: z.string().trim().min(1).max(100) });
export const MeSearchResults = z
  .object({
    items: z
      .array(
        z.object({
          kind: z.enum(ME_SEARCH_KINDS),
          id: z.uuid(),
          title: z.string(),
          subtitle: z.string().nullable(),
          link: z.string(),
        })
      )
      .max(8),
  })
  .meta({ id: 'MeSearchResults' });

// ---------------------------------------------------------------------------------------------------------------
// Opportunities (behind the `opportunities` flag)

const Option = z.object({ slug: z.string(), label: z.string() });
export const OpportunityDto = z
  .object({
    id: z.uuid(),
    brandDisplayName: z.string(),
    title: z.string(),
    description: z.string(),
    categories: z.array(Option),
    cities: z.array(z.string()),
    formats: z.array(Option),
    budget: z.object({
      minPaise: z.number().int().nullable(),
      maxPaise: z.number().int().nullable(),
      text: z.string().nullable(),
    }),
    applyBy: z.string(),
    applyOpen: z.boolean(),
    status: z.enum(OPPORTUNITY_STATUSES),
    publishedAt: Timestamp.nullable(),
    myApplication: z
      .object({ id: z.uuid(), status: z.enum(OPPORTUNITY_APPLICATION_STATUSES), statusLabel: z.string() })
      .nullable(),
  })
  .meta({ id: 'Opportunity' });
export const OpportunityPage = page(OpportunityDto, 'OpportunityPage');
export const OpportunityListQuery = z.object({ limit: Limit, cursor: Cursor });
export const OpportunityApplyRequest = z
  .object({
    pitch: z
      .string()
      .trim()
      .min(20, 'Tell the brand why you are a good fit (at least 20 characters).')
      .max(1500, 'Use at most 1500 characters.'),
  })
  .meta({ id: 'OpportunityApplyRequest' });
export const OpportunityApplicationDto = z
  .object({
    id: z.uuid(),
    opportunity: z.object({
      id: z.uuid(),
      title: z.string(),
      brandDisplayName: z.string(),
      applyBy: z.string(),
      status: z.enum(OPPORTUNITY_STATUSES),
    }),
    pitch: z.string(),
    status: z.enum(OPPORTUNITY_APPLICATION_STATUSES),
    statusLabel: z.string(),
    submittedAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'OpportunityApplication' });
export const OpportunityApplicationList = page(OpportunityApplicationDto, 'OpportunityApplicationList');
