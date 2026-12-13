import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { hash, verify } from '@node-rs/argon2';
import { fieldError } from '../../lib/errors';

// Passwords (BUILD_SPEC §9): argon2id, at least 10 characters, not in the common-password list.
// OWASP 2024+ argon2id baseline: 19 MiB memory, 2 iterations, 1 lane.
const ARGON2 = { algorithm: 2 /* Argon2id */, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string): Promise<string> => hash(password, ARGON2);

/** Constant-ish time for unknown accounts: verify against a real hash so timing does not reveal existence. */
let dummyHash: Promise<string> | null = null;
export async function verifyPassword(stored: string | null, password: string): Promise<boolean> {
  if (!stored) {
    dummyHash ??= hash('grovyn-dummy-password-for-timing', ARGON2);
    await verify(await dummyHash, password);
    return false;
  }
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

export interface PasswordPolicy {
  isCommon(password: string): boolean;
}

/** Loads data/common-passwords-10plus.txt.gz (see data/README.md for source and licence). */
export function loadPasswordPolicy(dataDir: string): PasswordPolicy {
  const list = gunzipSync(readFileSync(resolve(dataDir, 'common-passwords-10plus.txt.gz'))).toString('utf8');
  const set = new Set(list.split('\n').filter(Boolean));
  return { isCommon: (p) => set.has(p.toLowerCase()) };
}

/** Throws 400 on the given field when the password is too common or contains the email's local part. */
export function assertAcceptablePassword(policy: PasswordPolicy, password: string, email: string, field = 'password'): void {
  if (policy.isCommon(password)) throw fieldError(field, 'This password is too common. Choose a less predictable one.');
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && password.toLowerCase().includes(local))
    throw fieldError(field, 'Choose a password that does not contain your email address.');
}
