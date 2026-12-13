import { z } from 'zod';
import {
  ADMIN_APPLICATION_STATUSES,
  APPLICATION_ACTIONS,
  APPLICATION_STATES,
  REJECTION_REASONS,
} from '../applications';
import { PERMISSIONS, STAFF_ROLES } from '../staff';

// Staff auth and the admin endpoints built in P2 (review queue, admission settings).

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MfaCode = z.string().regex(/^\d{6}$/, 'Enter your password and a 6-digit code.');

export const StaffLoginRequest = z
  .object({
    email: z.string().trim().toLowerCase().max(254).regex(EMAIL, 'Please enter a valid email address.'),
    password: z.string().min(1).max(200),
  })
  .meta({ id: 'StaffLoginRequest' });

/** After the password step the session is limited until the second factor is done. */
export const StaffLoginResponse = z
  .object({ next: z.enum(['MFA', 'MFA_SETUP']) })
  .meta({ id: 'StaffLoginResponse' });

export const InviteAcceptRequest = z
  .object({
    token: z.string().min(16).max(200),
    password: z.string().min(12, 'Use at least 12 characters.').max(200),
  })
  .meta({ id: 'InviteAcceptRequest' });

export const MfaSetupResponse = z
  .object({
    /** otpauth:// URI for the authenticator app (QR code). Shown once; the secret is stored encrypted. */
    otpauthUrl: z.string(),
    secret: z.string(),
  })
  .meta({ id: 'MfaSetupResponse' });

export const MfaCodeRequest = z.object({ code: MfaCode }).meta({ id: 'MfaCodeRequest' });

export const StepUpRequest = z
  .object({ password: z.string().min(1, 'Enter your password and a 6-digit code.').max(200), code: MfaCode })
  .meta({ id: 'StepUpRequest' });

export const StaffMe = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    roles: z.array(z.enum(STAFF_ROLES)),
    permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [keyof typeof PERMISSIONS, ...(keyof typeof PERMISSIONS)[]])),
    mfaEnabled: z.boolean(),
    /** Elevated until this time after a step-up; null when not elevated. */
    stepUpUntil: z.iso.datetime().nullable(),
    idleTimeoutMinutes: z.number().int(),
  })
  .meta({ id: 'StaffMe' });
export type StaffMe = z.infer<typeof StaffMe>;

export const StepUpResponse = z.object({ stepUpUntil: z.iso.datetime() }).meta({ id: 'StepUpResponse' });

/* ---------- Review queue ---------- */

export const AdminApplicationTab = z.enum(['NEW', 'REVIEW', 'INFO', 'DONE']);

export const AdminApplicationListQuery = z.object({
  tab: AdminApplicationTab.default('NEW'),
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const StaffRef = z.object({ id: z.uuid(), name: z.string() }).nullable();

export const AdminApplicationSummary = z
  .object({
    id: z.uuid(),
    reference: z.string(),
    fullName: z.string(),
    email: z.string(),
    category: z.string(),
    location: z.string(),
    status: z.enum(ADMIN_APPLICATION_STATUSES),
    state: z.enum(APPLICATION_STATES),
    submittedAt: z.iso.datetime(),
    emailConfirmed: z.boolean(),
    assignee: StaffRef,
    /** Reference of an application from the same network within 24 h (never a reason to reject on its own). */
    possibleDuplicateOf: z.string().nullable(),
    creatorReplied: z.boolean(),
    version: z.number().int(),
  })
  .meta({ id: 'AdminApplicationSummary' });

export const AdminApplicationList = z
  .object({ items: z.array(AdminApplicationSummary), nextCursor: z.string().nullable() })
  .meta({ id: 'AdminApplicationList' });

export const AdminApplicationDetail = AdminApplicationSummary.extend({
  city: z.string().nullable(),
  instagram: z.string().nullable(),
  otherLink: z.string().nullable(),
  intro: z.string().nullable(),
  rubric: z.array(z.object({ key: z.string(), label: z.string(), checked: z.boolean() })),
  informationRequest: z
    .object({
      message: z.string(),
      requestedAt: z.iso.datetime(),
      response: z
        .object({ displayName: z.string(), city: z.string(), link: z.string(), note: z.string(), at: z.iso.datetime() })
        .nullable(),
    })
    .nullable(),
  decision: z
    .object({
      reason: z.enum(REJECTION_REASONS).nullable(),
      message: z.string().nullable(),
      by: StaffRef,
      at: z.iso.datetime(),
      reapplyFrom: z.iso.date().nullable(),
    })
    .nullable(),
  notes: z.array(z.object({ id: z.uuid(), body: z.string(), author: StaffRef, at: z.iso.datetime() })),
  history: z.array(
    z.object({
      at: z.iso.datetime(),
      action: z.string(),
      from: z.enum(APPLICATION_STATES).nullable(),
      to: z.enum(APPLICATION_STATES).nullable(),
      actor: StaffRef,
      note: z.string().nullable(),
    })
  ),
  allowedActions: z.array(z.enum(APPLICATION_ACTIONS)),
}).meta({ id: 'AdminApplicationDetail' });
export type AdminApplicationDetail = z.infer<typeof AdminApplicationDetail>;

const Version = z.number().int().min(1);

export const VersionOnlyRequest = z.object({ version: Version }).meta({ id: 'VersionOnlyRequest' });

export const ApproveRequest = z
  .object({ version: Version, note: z.string().trim().max(2000).default('') })
  .meta({ id: 'ApproveRequest' });

export const RequestInfoRequest = z
  .object({ version: Version, message: z.string().trim().min(10, 'Write at least 10 characters.').max(2000) })
  .meta({ id: 'RequestInfoRequest' });

export const RejectRequest = z
  .object({
    version: Version,
    reason: z.enum(REJECTION_REASONS),
    message: z.string().trim().min(10, 'Write a message to the creator (at least 10 characters).').max(2000),
    internalNote: z.string().trim().max(2000).default(''),
    allowReapply: z.boolean().default(true),
  })
  .meta({ id: 'RejectRequest' });

export const ReconsiderRequest = z
  .object({ version: Version, reason: z.string().trim().min(10, 'Write at least 10 characters.').max(2000) })
  .meta({ id: 'ReconsiderRequest' });

export const AssignRequest = z
  .object({ version: Version, staffId: z.uuid().nullable() })
  .meta({ id: 'AssignRequest' });

export const RubricRequest = z
  .object({ version: Version, checked: z.record(z.string().max(60), z.boolean()) })
  .meta({ id: 'RubricRequest' });

export const NoteRequest = z
  .object({ body: z.string().trim().min(1, 'Write a note.').max(2000) })
  .meta({ id: 'NoteRequest' });

/* ---------- Admission settings (waiting room) ---------- */

export const AdmissionSettings = z
  .object({
    applicationsOpen: z.boolean(),
    onboardingOpen: z.boolean(),
    waitingRoomOn: z.boolean(),
    maxActiveOnboarding: z.number().int().min(0).max(100_000),
    perMinute: z.number().int().min(0).max(10_000),
    perHour: z.number().int().min(0).max(100_000),
    batch: z.number().int().min(1).max(1_000),
    resubmitCooldownDays: z.number().int().min(0).max(365),
    version: z.number().int(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'AdmissionSettings' });
export type AdmissionSettings = z.infer<typeof AdmissionSettings>;

export const AdmissionSettingsPatch = z
  .object({
    version: Version,
    reason: z.string().trim().min(3, 'Give a reason for the change.').max(500),
    applicationsOpen: z.boolean().optional(),
    onboardingOpen: z.boolean().optional(),
    waitingRoomOn: z.boolean().optional(),
    maxActiveOnboarding: z.number().int().min(0).max(100_000).optional(),
    perMinute: z.number().int().min(0).max(10_000).optional(),
    perHour: z.number().int().min(0).max(100_000).optional(),
    batch: z.number().int().min(1).max(1_000).optional(),
    resubmitCooldownDays: z.number().int().min(0).max(365).optional(),
  })
  .meta({ id: 'AdmissionSettingsPatchRequest' });

export const PauseRequest = z
  .object({ reason: z.string().trim().min(3, 'Give a reason for the pause.').max(500) })
  .meta({ id: 'PauseRequest' });

export const ReleaseBatchResponse = z
  .object({ admitted: z.number().int(), stillWaiting: z.number().int() })
  .meta({ id: 'ReleaseBatchResponse' });

/** Real counts only (no estimates, Q27). */
export const AdmissionSummary = z
  .object({
    waiting: z.number().int(),
    settingUpNow: z.number().int(),
    admittedLastHour: z.number().int(),
    expiredLastHour: z.number().int(),
  })
  .meta({ id: 'AdmissionSummary' });
export type AdmissionSummary = z.infer<typeof AdmissionSummary>;
