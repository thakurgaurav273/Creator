import { ERROR_CATALOGUE, type ErrorCode, type ErrorEnvelope } from '@grovyn/contracts';
import type { ZodError } from 'zod';

/** An expected failure with a catalogued code. Anything else that reaches the error handler is a 500. */
export class AppError extends Error {
  readonly status: number;
  readonly fields: Record<string, string> | undefined;
  readonly details: Record<string, unknown> | undefined;
  /** Extra response headers, e.g. Retry-After for 429. */
  readonly headers: Record<string, string> | undefined;
  constructor(
    readonly code: ErrorCode,
    opts: {
      message?: string;
      fields?: Record<string, string>;
      details?: Record<string, unknown>;
      headers?: Record<string, string>;
      cause?: unknown;
    } = {}
  ) {
    super(opts.message ?? ERROR_CATALOGUE[code].message, { cause: opts.cause });
    this.name = 'AppError';
    this.status = ERROR_CATALOGUE[code].status;
    this.fields = opts.fields;
    this.details = opts.details;
    this.headers = opts.headers;
  }
}

export function validationError(err: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_';
    fields[key] ??= issue.message;
  }
  return new AppError('VALIDATION_FAILED', { fields });
}

/** A 400 for a single field, with the message the form shows next to it. */
export const fieldError = (field: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', { fields: { [field]: message } });

export function envelope(e: AppError, requestId: string): ErrorEnvelope {
  return {
    error: {
      code: e.code,
      message: e.message,
      ...(e.fields ? { fields: e.fields } : {}),
      ...(e.details ? { details: e.details } : {}),
      requestId,
    },
  };
}
