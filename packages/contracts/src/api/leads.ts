import { z } from 'zod';
import { isValidPhone, stripPhone } from '../forms';
import { LEAD_CLOSE_REASONS, LEAD_STATUSES, ROUTE_MAX_CREATORS } from '../platform-rules';
import { BUDGET_RANGES, CATEGORIES, CREATOR_CATEGORY_NOT_SURE, INDUSTRIES, TIMELINES } from '../reference';
import { SubmissionId } from './applications';

// Brand enquiries (FRONTEND_CONTRACT §1.3, §3.6, §4.4 Leads, §7.1/§7.3; Q22, Q30; ADR-017). One public endpoint for
// the landing form and the directory form; staff work them as "leads" and route them to creators.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const Timestamp = z.string();
const Limit = z.coerce.number().int().min(1).max(100).default(20);
const Cursor = z.string().max(400).optional();
const optionalText = (max: number, msg?: string) =>
  z
    .string()
    .trim()
    .max(max, msg ?? `Use at most ${max} characters.`)
    .nullish()
    .transform((v) => (v ? v : null));

export const BrandEnquirySubmitRequest = z
  .object({
    submissionId: SubmissionId,
    name: z.string().trim().min(2, 'Please enter your name.').max(100, 'Please use at most 100 characters.'),
    company: z
      .string()
      .trim()
      .min(2, 'Please enter your business or brand name.')
      .max(120, 'Please use at most 120 characters.'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, 'Please enter a valid email address.')
      .regex(EMAIL, 'Please enter a valid email address.'),
    phone: optionalText(20),
    /** "https:// or @handle" (landing placeholder): a link or an Instagram handle. */
    website: optionalText(300, 'Please use a shorter link.'),
    city: z.string().trim().min(2, 'Please enter your city.').max(80, 'Please use at most 80 characters.'),
    industry: z.enum(INDUSTRIES, { error: 'Please choose your industry.' }),
    creatorCategory: z.enum([...CATEGORIES, CREATOR_CATEGORY_NOT_SURE] as [string, ...string[]], {
      error: 'Please choose the creators you need.',
    }),
    budget: z.enum(BUDGET_RANGES, { error: 'Please choose a budget range.' }),
    timeline: z.enum(TIMELINES, { error: 'Please choose when you need this.' }),
    message: z
      .string()
      .trim()
      .min(20, 'Please describe what you need (at least 20 characters).')
      .max(1500, 'Please use at most 1500 characters.'),
    consentVersion: z.string().min(1, 'Please agree so we can share your requirement with creators.').max(40),
    /** Directory shortlist (Q22): the creators the brand picked. Staff still choose whom to route it to. */
    creatorSlugs: z.array(z.string().trim().toLowerCase().max(60)).max(20).default([]),
    source: z.enum(['landing', 'directory']).default('landing'),
    website_hp: z.string().max(200).default(''),
    /** Cloudflare Turnstile token from the widget; required only when the server has Turnstile on. */
    turnstileToken: z.string().max(2048).nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.phone !== null && !isValidPhone(v.phone))
      ctx.addIssue({
        code: 'custom',
        path: ['phone'],
        message: 'Please enter a valid phone number, or leave it empty.',
      });
  })
  .transform((v) => ({ ...v, phone: v.phone === null ? null : stripPhone(v.phone) }))
  .meta({ id: 'BrandEnquirySubmitRequest' });

export const BrandEnquirySubmitResponse = z
  .object({
    /** Shown to the brand ("Requirement received.") and quoted in emails, e.g. GRV-B-7K3M9Q2P. */
    reference: z.string(),
    /** A confirmation email to the brand is queued (sent by the worker); this is not a delivery receipt. */
    confirmationEmailQueued: z.boolean(),
  })
  .meta({ id: 'BrandEnquirySubmitResponse' });

// ---------------------------------------------------------------------------------------------------------------
// Admin: leads

const StaffRef = z.object({ id: z.uuid(), name: z.string() });

export const AdminLeadListQuery = z.object({
  filter: z.enum(['all', 'mine', 'unowned', 'overdue']).default('all'),
  status: z.enum(LEAD_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  limit: Limit,
  cursor: Cursor,
});

export const AdminLeadSummary = z
  .object({
    id: z.uuid(),
    reference: z.string(),
    organisation: z.string(),
    /** The email's domain; "repeat" when another enquiry shares it. */
    domain: z.string(),
    repeat: z.boolean(),
    industry: z.string().nullable(),
    lookingFor: z.string(),
    city: z.string().nullable(),
    budget: z.string().nullable(),
    timeline: z.string().nullable(),
    source: z.enum(['landing', 'directory', 'staff']),
    status: z.enum(LEAD_STATUSES),
    statusLabel: z.string(),
    column: z.string(),
    owner: StaffRef.nullable(),
    followUpOn: z.string().nullable(),
    overdue: z.boolean(),
    routedCount: z.number().int(),
    receivedAt: Timestamp,
    version: z.number().int(),
  })
  .meta({ id: 'AdminLeadSummary' });
export const AdminLeadPage = z
  .object({ items: z.array(AdminLeadSummary), nextCursor: z.string().nullable() })
  .meta({ id: 'AdminLeadPage' });

const PersonRef = z.object({ id: z.uuid(), slug: z.string(), displayName: z.string() });
export const AdminLeadDetail = AdminLeadSummary.extend({
  contact: z.object({
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
    website: z.string().nullable(),
  }),
  brief: z.string(),
  consentVersion: z.string().nullable(),
  closeReason: z.enum(LEAD_CLOSE_REASONS).nullable(),
  contactedAt: Timestamp.nullable(),
  blocked: z.boolean(),
  allowedNext: z.array(z.enum(LEAD_STATUSES)),
  requestedCreators: z.array(PersonRef),
  routed: z.array(
    PersonRef.extend({
      routedAt: Timestamp,
      creatorStatus: z.enum(['NEW', 'ACCEPTED', 'DECLINED', 'REPORTED']),
    })
  ),
  sameOrganisation: z.array(
    z.object({ id: z.uuid(), reference: z.string(), status: z.enum(LEAD_STATUSES), receivedAt: Timestamp })
  ),
  notes: z.array(z.object({ id: z.uuid(), body: z.string(), author: StaffRef.nullable(), at: Timestamp })),
  history: z.array(
    z.object({
      action: z.string(),
      from: z.string().nullable(),
      to: z.string().nullable(),
      by: StaffRef.nullable(),
      note: z.string().nullable(),
      at: Timestamp,
    })
  ),
}).meta({ id: 'AdminLeadDetail' });

export const AdminLeadPatch = z
  .object({
    version: z.number().int().min(1),
    status: z.enum(LEAD_STATUSES).optional(),
    ownerId: z.uuid().nullable().optional(),
    followUpOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31.')
      .nullable()
      .optional(),
    closeReason: z.enum(LEAD_CLOSE_REASONS).optional(),
    /** "I contacted them just now". */
    contacted: z.literal(true).optional(),
    note: optionalText(2000),
  })
  .meta({ id: 'AdminLeadPatchRequest' });

export const AdminLeadNoteRequest = z
  .object({ body: z.string().trim().min(1, 'Write a note.').max(2000) })
  .meta({ id: 'AdminLeadNoteRequest' });

export const AdminLeadMatches = z
  .object({
    items: z.array(
      PersonRef.extend({
        category: z.string().nullable(),
        city: z.string().nullable(),
        requested: z.boolean(),
        alreadyRouted: z.boolean(),
      })
    ),
    /** "Copy shortlist": one line per creator, `- Name (category, city): <public link>`. */
    shortlistText: z.string(),
  })
  .meta({ id: 'AdminLeadMatches' });

export const AdminLeadRouteRequest = z
  .object({
    creatorIds: z
      .array(z.uuid())
      .min(1, 'Tick at least one creator.')
      .max(ROUTE_MAX_CREATORS)
      .refine((a) => new Set(a).size === a.length, 'Each creator once.'),
  })
  .meta({ id: 'AdminLeadRouteRequest' });
