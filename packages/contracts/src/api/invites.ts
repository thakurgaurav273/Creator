import { z } from 'zod';

// Invite codes for the closed beta (BUILD_SPEC §19; ADR-020). Staff create them in the console; the plain code is
// returned once, at creation. A code is single use, expires, and can be revoked while unused.

/** Plain codes look like GRV-7K3M9-Q2P4X (Crockford base32); input is case and spacing tolerant. */
export const INVITE_CODE_PATTERN = /^GRV-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;
/** Upper-cases and removes spaces, so a code pasted from a message still matches. */
export const normaliseInviteCode = (v: string): string => v.replace(/\s+/g, '').toUpperCase();

export const InviteCodeStatus = z.enum(['ACTIVE', 'USED', 'EXPIRED', 'REVOKED']);

export const AdminInviteCode = z
  .object({
    id: z.uuid(),
    /** The last four characters, to tell codes apart in the list. The full code is never shown again. */
    hint: z.string(),
    label: z.string(),
    cohort: z.string(),
    status: InviteCodeStatus,
    createdAt: z.string(),
    createdBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    expiresAt: z.string(),
    usedAt: z.string().nullable(),
    /** Reference of the application that used it, e.g. GRV-A-7K3M9Q2P. */
    usedByReference: z.string().nullable(),
  })
  .meta({ id: 'AdminInviteCode' });

export const AdminInviteCodePage = z
  .object({ items: z.array(AdminInviteCode), nextCursor: z.string().nullable() })
  .meta({ id: 'AdminInviteCodePage' });

export const AdminInviteCodeListQuery = z.object({
  status: InviteCodeStatus.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(400).optional(),
});

export const InviteCodeCreateRequest = z
  .object({
    label: z.string().trim().min(1, 'Add a label, for example the batch or person.').max(80),
    count: z.number().int().min(1).max(25).default(1),
    expiresInDays: z.number().int().min(1).max(90).default(14),
    cohort: z.string().regex(/^[A-Z][A-Z_]{1,19}$/, 'Use capital letters, for example BETA.').default('BETA'),
  })
  .meta({ id: 'InviteCodeCreateRequest' });

export const InviteCodesCreated = z
  .object({
    /** Plain codes, shown only in this response. */
    codes: z.array(z.object({ id: z.uuid(), code: z.string() })),
    expiresAt: z.string(),
  })
  .meta({ id: 'InviteCodesCreated' });
