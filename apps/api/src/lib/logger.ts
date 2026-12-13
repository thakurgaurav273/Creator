import { pino, type DestinationStream, type Logger } from 'pino';

// Structured JSON logs (BUILD_SPEC §4 Logging). Never log secrets, tokens, passwords, PAN, GSTIN, bank account,
// phone or full email. Redaction is by key name at any of the first levels we log; request logs carry only the
// method, the path without its query string, and the request ID.

const SENSITIVE_KEYS = [
  'password',
  'newPassword',
  'currentPassword',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'totp',
  'totpSecret',
  'otp',
  'email',
  'phone',
  'pan',
  'gstin',
  'accountNumber',
  'bankAccount',
  'ifsc',
  'upiId',
  'authorization',
  'cookie',
  'databaseUrl',
  'DATABASE_URL',
  'DATABASE_MIGRATOR_URL',
];

export const REDACT_PATHS = [
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map((k) => `*.${k}`),
  ...SENSITIVE_KEYS.map((k) => `*.*.${k}`),
  'res.headers["set-cookie"]',
];

export function createLogger(
  opts: { level: string; service: string; version: string },
  destination?: DestinationStream
): Logger {
  return pino(
    {
      level: opts.level,
      base: { service: opts.service, version: opts.version },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      formatters: { level: (label) => ({ level: label }) },
    },
    destination
  );
}

export type { Logger };
