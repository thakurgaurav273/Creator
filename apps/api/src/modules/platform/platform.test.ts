import {
  LEAD_STATUSES,
  LEAD_TERMINAL,
  OPPORTUNITY_APPLICATION_STATUSES,
  OPPORTUNITY_STATUSES,
  PRIVACY_KINDS,
  PRIVACY_STATUSES,
  SAFETY_ACTIONS,
  SAFETY_STATUSES,
  applyOpen,
  flagOn,
  leadAfterContact,
  leadColumn,
  leadMove,
  opportunityApplicationMove,
  opportunityMove,
  privacyMove,
  safetyCanDecide,
  safetyDecisionStatus,
  safetyManualMove,
  type LeadStatus,
  type OpportunityApplicationActor,
  type PrivacyActor,
} from '@grovyn/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readZip, zip } from '../../lib/zip';
import { budgetText } from '../opportunities/service';

// P7 rules (ADR-017): every allowed and forbidden transition of each state machine, plus flags, zip and budgets.

const pairs = <T extends string>(xs: readonly T[]) => xs.flatMap((a) => xs.map((b) => [a, b] as const));

describe('brand enquiry (lead) pipeline', () => {
  const allowed: Record<LeadStatus, LeadStatus[]> = {
    NEW: ['REVIEWING', 'CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
    REVIEWING: ['CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
    CONTACTED: ['QUALIFIED', 'IN_DISCUSSION', 'NOT_QUALIFIED', 'CLOSED'],
    QUALIFIED: ['IN_DISCUSSION', 'CONVERTED', 'CLOSED'],
    IN_DISCUSSION: ['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'],
    CONVERTED: ['REVIEWING'],
    CLOSED: ['REVIEWING'],
    NOT_QUALIFIED: ['REVIEWING'],
  };
  it.each(pairs(LEAD_STATUSES))('%s → %s', (from, to) => {
    const ok = allowed[from].includes(to);
    expect(leadMove(from, to, true)).toBe(ok ? 'OK' : 'NOT_ALLOWED');
    // Only admins may reopen a closed enquiry; everything else is the same for non-admins.
    expect(leadMove(from, to, false)).toBe(
      !ok ? 'NOT_ALLOWED' : LEAD_TERMINAL.includes(from) ? 'FORBIDDEN_REOPEN' : 'OK'
    );
  });
  it('counts 20 allowed moves', () => {
    expect(pairs(LEAD_STATUSES).filter(([a, b]) => leadMove(a, b, true) === 'OK')).toHaveLength(20);
  });
  it('"I contacted them just now" and board columns', () => {
    expect(leadAfterContact('NEW')).toBe('CONTACTED');
    expect(leadAfterContact('REVIEWING')).toBe('CONTACTED');
    expect(leadAfterContact('QUALIFIED')).toBe('QUALIFIED');
    expect(leadColumn('NOT_QUALIFIED')).toBe('Closed');
    expect(leadColumn('IN_DISCUSSION')).toBe('In discussion');
  });
});

describe('safety cases', () => {
  const manual = new Set([
    'OPEN>INVESTIGATING',
    'INVESTIGATING>OPEN',
    'ACTION_TAKEN>APPEALED',
    'DISMISSED>APPEALED',
    'APPEALED>INVESTIGATING',
  ]);
  it.each(pairs(SAFETY_STATUSES))('manual %s → %s', (from, to) => {
    expect(safetyManualMove(from, to)).toBe(manual.has(`${from}>${to}`));
  });
  it.each(SAFETY_STATUSES)('a decision can be recorded on %s only while open', (s) => {
    expect(safetyCanDecide(s)).toBe(['OPEN', 'INVESTIGATING', 'APPEALED'].includes(s));
  });
  it.each(SAFETY_ACTIONS)('%s closes the case as dismissed only for no action', (a) => {
    expect(safetyDecisionStatus(a)).toBe(a === 'NO_ACTION' ? 'DISMISSED' : 'ACTION_TAKEN');
  });
});

describe('privacy requests', () => {
  const actors: PrivacyActor[] = ['CREATOR', 'STAFF', 'SYSTEM'];
  const table: Record<string, Record<string, PrivacyActor[]>> = {
    OPEN: {
      IN_PROGRESS: ['STAFF', 'SYSTEM'],
      ON_HOLD: ['STAFF'],
      COMPLETED: ['STAFF', 'SYSTEM'],
      CANCELLED: ['CREATOR', 'STAFF'],
    },
    IN_PROGRESS: { OPEN: ['SYSTEM'], ON_HOLD: ['STAFF'], COMPLETED: ['STAFF', 'SYSTEM'], CANCELLED: ['STAFF'] },
    ON_HOLD: { OPEN: ['STAFF'], IN_PROGRESS: ['STAFF'], CANCELLED: ['CREATOR', 'STAFF'] },
  };
  const expected = (k: string, f: string, t: string, a: PrivacyActor): boolean => {
    if (!(table[f]?.[t] ?? []).includes(a)) return false;
    if (t === 'COMPLETED' && a === 'STAFF' && k !== 'CORRECTION') return false;
    if (t === 'CANCELLED' && a === 'CREATOR' && k !== 'DELETE') return false;
    return true;
  };
  const cases = PRIVACY_KINDS.flatMap((k) =>
    pairs(PRIVACY_STATUSES).flatMap(([f, t]) => actors.map((a) => [k, f, t, a] as const))
  );
  it.each(cases)('%s %s → %s by %s', (k, f, t, a) => {
    expect(privacyMove(k, f, t, a)).toBe(expected(k, f, t, a));
  });
  it('staff never complete an export or a deletion by hand; creators cancel only deletions', () => {
    expect(privacyMove('DELETE', 'OPEN', 'COMPLETED', 'STAFF')).toBe(false);
    expect(privacyMove('EXPORT', 'IN_PROGRESS', 'COMPLETED', 'STAFF')).toBe(false);
    expect(privacyMove('CORRECTION', 'IN_PROGRESS', 'COMPLETED', 'STAFF')).toBe(true);
    expect(privacyMove('DELETE', 'OPEN', 'COMPLETED', 'SYSTEM')).toBe(true);
    expect(privacyMove('EXPORT', 'OPEN', 'CANCELLED', 'CREATOR')).toBe(false);
    expect(privacyMove('DELETE', 'ON_HOLD', 'CANCELLED', 'CREATOR')).toBe(true);
  });
});

describe('opportunities', () => {
  it.each(pairs(OPPORTUNITY_STATUSES))('listing %s → %s', (from, to) => {
    expect(opportunityMove(from, to)).toBe(['DRAFT>OPEN', 'OPEN>CLOSED', 'CLOSED>OPEN'].includes(`${from}>${to}`));
  });
  const appAllowed = new Set([
    'SUBMITTED>SHORTLISTED>STAFF',
    'SUBMITTED>NOT_SELECTED>STAFF',
    'SUBMITTED>WITHDRAWN>CREATOR',
    'SHORTLISTED>NOT_SELECTED>STAFF',
    'SHORTLISTED>WITHDRAWN>CREATOR',
    'SHORTLISTED>SUBMITTED>STAFF',
    'NOT_SELECTED>SHORTLISTED>STAFF',
    'WITHDRAWN>SUBMITTED>CREATOR',
  ]);
  const actors: OpportunityApplicationActor[] = ['CREATOR', 'STAFF'];
  it.each(pairs(OPPORTUNITY_APPLICATION_STATUSES).flatMap(([f, t]) => actors.map((a) => [f, t, a] as const)))(
    'application %s → %s by %s',
    (f, t, a) => {
      expect(opportunityApplicationMove(f, t, a)).toBe(appAllowed.has(`${f}>${t}>${a}`));
    }
  );
  it('applying is open through the apply-by date (IST) and closed the day after', () => {
    expect(applyOpen('2026-12-31', '2026-12-31')).toBe(true);
    expect(applyOpen('2026-12-31', '2027-01-01')).toBe(false);
    expect(applyOpen('2026-12-31', '2026-12-01')).toBe(true);
  });
  it('budget text uses Indian grouping and says only what is known', () => {
    expect(budgetText(2_500_000, 10_000_000)).toBe('₹25,000 to ₹1,00,000');
    expect(budgetText(2_500_000, null)).toBe('From ₹25,000');
    expect(budgetText(null, 50_000_000)).toBe('Up to ₹5,00,000');
    expect(budgetText(null, null)).toBeNull();
    expect(budgetText(500_000, 500_000)).toBe('₹5,000');
  });
});

describe('feature flags', () => {
  it('a kill switch is on or off for everyone; a feature can be on for listed users', () => {
    expect(flagOn({ kind: 'KILL_SWITCH', enabled: true, userIds: [] }, 'u1')).toBe(true);
    expect(flagOn({ kind: 'KILL_SWITCH', enabled: false, userIds: ['u1'] }, 'u1')).toBe(false);
    expect(flagOn({ kind: 'FEATURE', enabled: false, userIds: ['u1'] }, 'u1')).toBe(true);
    expect(flagOn({ kind: 'FEATURE', enabled: false, userIds: ['u1'] }, 'u2')).toBe(false);
    expect(flagOn({ kind: 'FEATURE', enabled: false, userIds: ['u1'] }, null)).toBe(false);
    expect(flagOn({ kind: 'FEATURE', enabled: true, userIds: [] })).toBe(true);
  });
});

describe('zip writer', () => {
  it('round-trips any files (UTF-8 names and contents) with valid CRCs', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(
          fc.record({
            name: fc.stringMatching(/^[a-z][a-z0-9_]{0,20}\/[a-zअ-ह0-9_]{1,20}\.(json|csv)$/),
            data: fc.string({ maxLength: 2000 }),
          }),
          { selector: (e) => e.name, maxLength: 12 }
        ),
        (entries) => {
          const out = readZip(zip(entries));
          expect([...out.keys()]).toEqual(entries.map((e) => e.name));
          for (const e of entries) expect(out.get(e.name)?.toString('utf8')).toBe(e.data);
        }
      ),
      { numRuns: 50 }
    );
  });
  it('refuses unsafe entry names', () => {
    expect(() => zip([{ name: '../x', data: '' }])).toThrow();
    expect(() => zip([{ name: '/abs', data: '' }])).toThrow();
  });
});
