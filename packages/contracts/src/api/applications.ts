import { z } from 'zod';
import { APPLICATION_STATES } from '../applications';
import { isValidPhone, normaliseInstagram, stripPhone } from '../forms';

// Public application endpoints (FRONTEND_CONTRACT §1.2, Q18). Field rules and messages are the landing form's.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** The landing form's submissionId: crypto.randomUUID(), or 'id-<ms>-<hex>' when randomUUID is unavailable. */
export const SubmissionId = z
  .string()
  .regex(/^[A-Za-z0-9-]{8,100}$/, 'submissionId must be 8–100 letters, digits or dashes');

const optional = (max: number, msg?: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .nullish()
    .transform((v) => (v ? v : null));

export const ApplicationSubmitRequest = z
  .object({
    submissionId: SubmissionId,
    fullName: z.string().trim().min(2, 'Please enter your full name.').max(100, 'Please use at most 100 characters.'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, 'Please enter a valid email address.')
      .regex(EMAIL, 'Please enter a valid email address.'),
    category: z.string().trim().min(1, 'Please choose a category.'),
    location: z.string().trim().min(1, 'Please choose where you are based.'),
    city: optional(80, 'Please use at most 80 characters.'),
    instagram: optional(60),
    otherLink: optional(500, 'Please use a shorter link.'),
    intro: optional(300, 'Please use at most 300 characters.'),
    phone: optional(20),
    ageConfirmed: z.literal(true, { error: 'Grovyn is currently open to creators aged 18 and over.' }),
    consentVersion: z.string().min(1, 'Please agree so we can review your application.'),
    website_hp: z.string().max(200).default(''),
    /** Closed beta: lets the application in while public applications are paused (single use). */
    inviteCode: z
      .string()
      .trim()
      .max(40)
      .nullish()
      .transform((v) => (v ? v.replace(/\s+/g, '').toUpperCase() : null)),
    /** Cloudflare Turnstile token from the widget; required only when the server has Turnstile on. */
    turnstileToken: z.string().max(2048).nullish(),
    source: z.enum(['landing']).default('landing'),
  })
  .superRefine((v, ctx) => {
    if (v.instagram !== null && normaliseInstagram(v.instagram) === null)
      ctx.addIssue({
        code: 'custom',
        path: ['instagram'],
        message: "That doesn't look like an Instagram handle. Use letters, numbers, dots or underscores.",
      });
    if (v.otherLink !== null && !/^https?:\/\/\S+\.\S+/.test(v.otherLink))
      ctx.addIssue({ code: 'custom', path: ['otherLink'], message: 'Please enter a full link starting with https://' });
    if (v.instagram === null && v.otherLink === null)
      ctx.addIssue({ code: 'custom', path: ['otherLink'], message: 'Please add your Instagram handle or one link to your work.' });
    if (v.phone !== null && !isValidPhone(v.phone))
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Please enter a valid phone number, or leave it empty.' });
    if (v.website_hp !== '') ctx.addIssue({ code: 'custom', path: ['website_hp'], message: 'Leave this field empty.' });
  })
  .transform((v) => ({
    ...v,
    instagram: v.instagram === null ? null : normaliseInstagram(v.instagram) || null,
    phone: v.phone === null ? null : stripPhone(v.phone),
  }))
  .meta({ id: 'ApplicationSubmitRequest' });
export type ApplicationSubmitRequest = z.infer<typeof ApplicationSubmitRequest>;

export const ApplicationSubmitResponse = z
  .object({
    /** Shown to the applicant and quoted in support emails, e.g. GRV-A-7K3M9Q2P. */
    reference: z.string(),
    state: z.literal('APPLICATION_SUBMITTED'),
    /** A confirmation email is queued (sent by the worker); this is not a delivery receipt. */
    confirmationEmailQueued: z.literal(true),
  })
  .meta({ id: 'ApplicationSubmitResponse' });

export const TokenRequest = z
  .object({ token: z.string().min(16).max(200) })
  .meta({ id: 'TokenRequest' });

export const EmailOnlyRequest = z
  .object({ email: z.string().trim().toLowerCase().max(254).regex(EMAIL, 'Please enter a valid email address.') })
  .meta({ id: 'EmailOnlyRequest' });

/** Generic "accepted" answer that does not reveal whether an account or application exists. */
export const AcceptedResponse = z
  .object({ accepted: z.literal(true) })
  .meta({ id: 'AcceptedResponse' });

export const ConfirmEmailResponse = z
  .object({ reference: z.string(), emailConfirmed: z.literal(true) })
  .meta({ id: 'ConfirmEmailResponse' });

export const ApplicantStatus = z
  .object({
    reference: z.string(),
    state: z.enum(APPLICATION_STATES),
    submittedAt: z.iso.datetime(),
    emailConfirmed: z.boolean(),
    informationRequest: z
      .object({ message: z.string(), requestedAt: z.iso.datetime(), respondedAt: z.iso.datetime().nullable() })
      .nullable(),
    rejection: z
      .object({
        message: z.string(),
        /** Calendar date (creator timezone) from which they may apply again; null when they may not. */
        reapplyFrom: z.iso.date().nullable(),
      })
      .nullable(),
  })
  .meta({ id: 'ApplicantStatus' });
export type ApplicantStatus = z.infer<typeof ApplicantStatus>;

/** Answer to an information request (gate form "Update your application", Q18). */
export const ApplicantResponseRequest = z
  .object({
    token: z.string().min(16).max(200),
    displayName: z.string().trim().min(1, 'Add your creator name.').max(100),
    city: z.string().trim().min(1, 'Add your city or town.').max(80),
    link: z
      .string()
      .trim()
      .max(500)
      .regex(/^https:\/\/[^\s.]+\.\S+/, 'Add a public link to your work starting with https://'),
    note: z.string().trim().max(1000).default(''),
  })
  .meta({ id: 'ApplicantResponseRequest' });
