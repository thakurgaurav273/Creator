import { parseArgs } from 'node:util';
import { STAFF_ROLES, type StaffRole } from '@grovyn/contracts';
import { sql } from 'kysely';
import { z } from 'zod';
import { adminCliEnvSchema, ConfigError, loadConfig } from '../config';
import { createDb, createPool } from '../db/pool';
import { AppError } from '../lib/errors';
import { createSessionStore } from '../modules/auth/sessions';
import { createStaffService } from '../modules/staff/service';
import { buildDeps } from '../wire';

// D7: the first console admins are created from the command line, never from the web.
//   bootstrap-admin --email neha@grovyn.in --name "Neha" [--roles SUPER_ADMIN,ADMIN] [--allow-additional]
// Creates an invitation (24 h link). The link is emailed (when the worker has an email provider) and printed here,
// so the first admin can get in before email is set up. Refuses when a super admin already exists, unless
// --allow-additional is given.

const USAGE = 'usage: bootstrap-admin --email <email> --name <name> [--roles SUPER_ADMIN,ADMIN] [--allow-additional]';

async function main(): Promise<number> {
  let args;
  try {
    args = parseArgs({
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        roles: { type: 'string', default: 'SUPER_ADMIN' },
        'allow-additional': { type: 'boolean', default: false },
      },
      args: process.argv.slice(2).filter((a) => a !== '--'),
    }).values;
  } catch {
    console.error(USAGE);
    return 2;
  }
  const email = z.email().safeParse(args.email?.trim().toLowerCase());
  const name = args.name?.trim();
  const roles = (args.roles ?? '').split(',').map((r) => r.trim());
  if (!email.success || !name || !roles.length || !roles.every((r) => (STAFF_ROLES as readonly string[]).includes(r))) {
    console.error(USAGE);
    console.error(`roles: ${STAFF_ROLES.join(', ')}`);
    return 2;
  }

  let config;
  try {
    config = loadConfig(adminCliEnvSchema);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
  const pool = createPool({
    connectionString: (config.DATABASE_MIGRATOR_URL ?? config.DATABASE_URL) as string,
    max: 2,
    statementTimeoutMs: 30_000,
    applicationName: 'grovyn-bootstrap-admin',
  });
  const db = createDb(pool);
  try {
    if (!args['allow-additional']) {
      const existing = await db
        .selectFrom('staff_members')
        .select('user_id')
        .where('status', 'in', ['ACTIVE', 'INVITED'])
        .where(sql<boolean>`'SUPER_ADMIN' = ANY (roles)`)
        .executeTakeFirst();
      if (existing) {
        console.error('A super admin already exists. Invite people from the console, or pass --allow-additional.');
        return 1;
      }
    }
    const deps = buildDeps({ db, security: config });
    const sessions = createSessionStore(db, { secureCookies: true, creator: { idleMinutes: 1, maxMinutes: 1 }, staff: { idleMinutes: 1, maxMinutes: 1 } });
    const staff = createStaffService(deps, sessions);
    const r = await staff.invite({ email: email.data, name, roles: roles as StaffRole[], invitedBy: null });
    process.stdout.write(
      `Invitation created for ${email.data} (${roles.join(', ')}).\n` +
        'The link works once, for 24 hours. It has also been queued as an email.\n' +
        `${r.acceptUrl}\n`
    );
    return 0;
  } catch (e) {
    if (e instanceof AppError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  } finally {
    await db.destroy();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
);
