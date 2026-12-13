import { z } from 'zod';

// Error catalogue (BUILD_SPEC §8). Every code the API can return is listed here with its HTTP status and
// default message. docs/ERRORS.md documents the same list; a test fails if the two drift apart.
// Codes are added by the phase that first returns them.
export const ERROR_CATALOGUE = {
  VALIDATION_FAILED: { status: 400, message: 'Some fields need attention.' },
  INVALID_JSON: { status: 400, message: 'The request body is not valid JSON.' },
  NOT_FOUND: { status: 404, message: 'Not found.' },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The request body is too large.' },
  INTERNAL_ERROR: { status: 500, message: 'Something went wrong on our side. Please try again.' },
  OUT_OF_SCOPE: { status: 501, message: 'This feature is not part of Grovyn yet.' },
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
