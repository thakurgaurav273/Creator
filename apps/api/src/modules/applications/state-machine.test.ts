import {
  adminStatusOf,
  APPLICATION_ACTIONS,
  APPLICATION_STATES,
  applicationTargets,
  canTransition,
  staffActions,
  type ApplicationAction,
  type ApplicationState,
} from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';

// BUILD_SPEC §7: "a unit test for every allowed and forbidden transition". The expected table is written out
// independently of the implementation (admin NEXT_APP + the waiting room + claim).

const ALLOWED: [ApplicationState, ApplicationAction, ApplicationState][] = [
  ['APPLICATION_SUBMITTED', 'START_REVIEW', 'UNDER_REVIEW'],
  ['APPLICATION_SUBMITTED', 'APPROVE', 'APPROVED'],
  ['APPLICATION_SUBMITTED', 'APPROVE', 'WAITING_FOR_CAPACITY'],
  ['APPLICATION_SUBMITTED', 'REQUEST_INFO', 'ADDITIONAL_INFORMATION_REQUIRED'],
  ['APPLICATION_SUBMITTED', 'REJECT', 'REJECTED'],
  ['UNDER_REVIEW', 'APPROVE', 'APPROVED'],
  ['UNDER_REVIEW', 'APPROVE', 'WAITING_FOR_CAPACITY'],
  ['UNDER_REVIEW', 'REQUEST_INFO', 'ADDITIONAL_INFORMATION_REQUIRED'],
  ['UNDER_REVIEW', 'REJECT', 'REJECTED'],
  ['ADDITIONAL_INFORMATION_REQUIRED', 'BACK_TO_REVIEW', 'UNDER_REVIEW'],
  ['ADDITIONAL_INFORMATION_REQUIRED', 'REJECT', 'REJECTED'],
  ['WAITING_FOR_CAPACITY', 'ADMIT', 'APPROVED'],
  ['APPROVED', 'CLAIM', 'ACTIVATED'],
  ['APPROVED', 'EXPIRE', 'WAITING_FOR_CAPACITY'],
  ['REJECTED', 'RECONSIDER', 'UNDER_REVIEW'],
];
const key = (f: string, a: string, t: string) => `${f} ${a} ${t}`;
const allowedSet = new Set(ALLOWED.map(([f, a, t]) => key(f, a, t)));

describe('application state machine', () => {
  const all: [ApplicationState, ApplicationAction, ApplicationState][] = [];
  for (const f of APPLICATION_STATES) for (const a of APPLICATION_ACTIONS) for (const t of APPLICATION_STATES) all.push([f, a, t]);

  it.each(ALLOWED)('allows %s --%s--> %s', (f, a, t) => {
    expect(canTransition(f, a, t)).toBe(true);
  });

  it(`forbids every other combination (${APPLICATION_STATES.length * APPLICATION_ACTIONS.length * APPLICATION_STATES.length - ALLOWED.length} cases)`, () => {
    const wronglyAllowed = all.filter(([f, a, t]) => !allowedSet.has(key(f, a, t)) && canTransition(f, a, t));
    expect(wronglyAllowed).toEqual([]);
  });

  it('ACTIVATED is terminal', () => {
    for (const a of APPLICATION_ACTIONS) expect(applicationTargets('ACTIVATED', a)).toEqual([]);
  });

  it('staff actions exclude system actions (ADMIT, EXPIRE, CLAIM)', () => {
    expect(staffActions('APPLICATION_SUBMITTED').sort()).toEqual(['APPROVE', 'REJECT', 'REQUEST_INFO', 'START_REVIEW']);
    expect(staffActions('APPROVED')).toEqual([]);
    expect(staffActions('WAITING_FOR_CAPACITY')).toEqual([]);
    expect(staffActions('REJECTED')).toEqual(['RECONSIDER']);
  });

  it('maps every stored state to one of the admin panel statuses (Q2)', () => {
    expect(APPLICATION_STATES.map(adminStatusOf)).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'INFO_REQUESTED',
      'APPROVED',
      'APPROVED',
      'REJECTED',
      'APPROVED',
    ]);
  });
});
