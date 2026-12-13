import { ERROR_CATALOGUE, type ErrorCode, type ErrorEnvelope } from '@grovyn/contracts';
import type { ZodError } from 'zod';

/** An expected failure with a catalogued code. Anything else that reaches the error handler is a 500. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    opts: { message?: string; fields?: Record<string, string>; cause?: unknown } = {}
  ) {
    super(opts.message ?? ERROR_CATALOGUE[code].message, { cause: opts.cause });
    this.name = 'AppError';
    this.status = ERROR_CATALOGUE[code].status;
    this.fields = opts.fields;
  }
  readonly fields: Record<string, string> | undefined;
}

export function validationError(err: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_';
    fields[key] ??= issue.message;
  }
  return new AppError('VALIDATION_FAILED', { fields });
}

export function envelope(e: AppError, requestId: string): ErrorEnvelope {
  return {
    error: {
      code: e.code,
      message: e.message,
      ...(e.fields ? { fields: e.fields } : {}),
      requestId,
    },
  };
}
