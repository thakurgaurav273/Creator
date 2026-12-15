import { z } from 'zod';

// Error catalogue (BUILD_SPEC §8). Every code the API can return is listed here with its HTTP status and
// default message. docs/ERRORS.md documents the same list; a test fails if the two drift apart.
// Codes are added by the phase that first returns them.
export const ERROR_CATALOGUE = {
  // 400
  VALIDATION_FAILED: { status: 400, message: 'Some fields need attention.' },
  INVALID_JSON: { status: 400, message: 'The request body is not valid JSON.' },
  TOKEN_INVALID: { status: 400, message: 'This link is not valid. Please request a new one.' },
  // 401
  UNAUTHENTICATED: { status: 401, message: 'Please sign in to continue.' },
  INVALID_CREDENTIALS: { status: 401, message: 'Email or password is incorrect.' },
  MFA_REQUIRED: { status: 401, message: 'Enter the code from your authenticator app to continue.' },
  MFA_SETUP_REQUIRED: { status: 401, message: 'Set up your authenticator app to continue.' },
  INVALID_MFA_CODE: { status: 401, message: "That code didn't work. Enter the newest 6-digit code." },
  // 403
  FORBIDDEN: { status: 403, message: "You don't have permission to do this." },
  CSRF_FAILED: { status: 403, message: 'Your session check failed. Reload the page and try again.' },
  STEP_UP_REQUIRED: { status: 403, message: "Confirm it's you to continue." },
  ACCOUNT_SUSPENDED: { status: 403, message: 'This account is suspended. Email contact@grovyn.in for help.' },
  // 404
  NOT_FOUND: { status: 404, message: 'Not found.' },
  FEATURE_OFF: { status: 404, message: "This isn't available yet." },
  // 409
  VERSION_CONFLICT: { status: 409, message: 'Someone else changed this. Reload to see the latest version.' },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: 'This request ID was already used for a different request.' },
  APPLICATION_EXISTS: { status: 409, message: 'You already have an application with this email.' },
  ACCOUNT_EXISTS: { status: 409, message: 'An account with this email already exists. Please sign in instead.' },
  EMAIL_TAKEN: { status: 409, message: 'That email is already used by another account.' },
  SLUG_TAKEN: { status: 409, message: 'That profile link is taken. Try another one.' },
  BRAND_EXISTS: { status: 409, message: 'You already have a brand with this name.' },
  DUPLICATE_ENQUIRY: { status: 409, message: 'We already received a similar requirement from this email in the last day.' },
  REQUEST_OPEN: { status: 409, message: 'You already have a request like this in progress.' },
  // 410
  TOKEN_EXPIRED: { status: 410, message: 'This link has expired. Please request a new one.' },
  TOKEN_USED: { status: 410, message: 'This link was already used. Please request a new one.' },
  UPLOAD_EXPIRED: { status: 410, message: 'This upload took too long. Please choose the file again.' },
  EXPORT_EXPIRED: { status: 410, message: 'This export has expired. Request a new one.' },
  // 413
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The request body is too large.' },
  // 422
  INVALID_TRANSITION: { status: 422, message: "This can't be done from the current state." },
  // One generic answer for every refused network action (self, a block either way, cooldown, the other creator's
  // settings), so the answer never reveals a block (§5 Network).
  NOT_ALLOWED: { status: 422, message: "This can't be sent to this creator." },
  PUBLISH_FIRST: { status: 422, message: 'Publish your profile first, so other creators can see who you are.' },
  EMAIL_NOT_CONFIRMED: { status: 422, message: "The applicant hasn't confirmed their email yet." },
  RESUBMIT_COOLDOWN: { status: 422, message: 'You can apply again later.' },
  REAPPLY_NOT_ALLOWED: {
    status: 422,
    message: "You can't apply again with this email. Email contact@grovyn.in if you think this is a mistake.",
  },
  CONSENT_VERSION_OUTDATED: {
    status: 422,
    message: 'The privacy notice has changed. Reload the page to see the latest version.',
  },
  PROFILE_INCOMPLETE: { status: 422, message: 'Your profile needs a few more details before it can be published.' },
  BIO_LINK_LIMIT: { status: 422, message: 'You can add up to 10 links.' },
  FEATURE_LIMIT: { status: 422, message: 'You can feature up to 6 pieces.' },
  MEDIA_NOT_READY: { status: 422, message: 'This image is still being processed or was not accepted. Try again in a moment.' },
  BRAND_IN_USE: { status: 422, message: 'This brand has deals or collaborations, so it cannot be deleted.' },
  DEAL_CLOSED: { status: 422, message: 'This deal is closed. Reopen it to make changes.' },
  LIVE_URL_REQUIRED: { status: 422, message: 'Add the link to the published post first.' },
  INVOICE_LOCKED: { status: 422, message: 'This invoice has been issued, so its amounts and client cannot change.' },
  INVOICE_NOT_ISSUED: { status: 422, message: 'Issue this invoice before recording payments or reminders.' },
  INVOICE_HAS_PAYMENTS: { status: 422, message: 'This invoice has payments. Delete them before voiding it.' },
  PAYMENT_EXCEEDS_BALANCE: { status: 422, message: 'That is more than the balance on this invoice.' },
  APPLY_CLOSED: { status: 422, message: 'Applications for this opportunity have closed.' },
  LAST_SUPER_ADMIN: { status: 422, message: 'Keep at least one active super admin.' },
  // 429
  RATE_LIMITED: { status: 429, message: 'Too many attempts. Please wait a moment and try again.' },
  // 5xx
  INTERNAL_ERROR: { status: 500, message: 'Something went wrong on our side. Please try again.' },
  OUT_OF_SCOPE: { status: 501, message: 'This feature is not part of Grovyn yet.' },
  APPLICATIONS_PAUSED: { status: 503, message: 'Applications are paused for a short while. Please try again later.' },
  STORAGE_UNAVAILABLE: { status: 503, message: 'Uploads are not available right now. Please try again later.' },
  MAINTENANCE: { status: 503, message: 'Grovyn is being updated for a few minutes. You can still browse; please try your change again shortly.' },
  FEATURE_PAUSED: { status: 503, message: 'This is paused for a short while. Please try again later.' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'Grovyn is not ready to take requests. Please try again shortly.' },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CATALOGUE;
export const ERROR_CODES = Object.keys(ERROR_CATALOGUE) as ErrorCode[];

export const ErrorEnvelope = z
  .object({
    error: z.object({
      code: z.enum(ERROR_CODES as [ErrorCode, ...ErrorCode[]]),
      message: z.string(),
      /** Field path → message, for 400 VALIDATION_FAILED. */
      fields: z.record(z.string(), z.string()).optional(),
      /** Extra machine-readable detail for some codes (e.g. reapplyFrom for RESUBMIT_COOLDOWN). */
      details: z.record(z.string(), z.unknown()).optional(),
      requestId: z.string(),
    }),
  })
  .meta({ id: 'ErrorEnvelope' });
export type ErrorEnvelope = z.infer<typeof ErrorEnvelope>;

/**
 * Features that are out of scope at launch (BUILD_SPEC §3). Their API paths answer 501 OUT_OF_SCOPE so a
 * client gets a documented answer instead of a 404. Paths are relative to /api/v1.
 */
export const OUT_OF_SCOPE_PATHS = [
  { path: '/feed', feature: 'Public feed' },
  { path: '/messages', feature: 'Messaging' },
  { path: '/ai', feature: 'AI features' },
  { path: '/payouts', feature: 'Payment settlement (Grovyn does not move money)' },
  { path: '/e-signatures', feature: 'E-signatures' },
  { path: '/teams', feature: 'Team accounts' },
  { path: '/integrations', feature: 'Official social platform integrations' },
  { path: '/me/automations', feature: 'Instagram automations' },
] as const;
