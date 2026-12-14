import {
  addCalendarDays,
  addMonths,
  bucketsFor,
  canCollabStatus,
  canDealTransition,
  canInboxTransition,
  canTaskTransition,
  COLLAB_STATUS_CODES,
  collabStatusAfterDeliverable,
  DEAL_ACTIONS,
  DEAL_STAGES,
  DealWinRequest,
  DELIVERABLE_STATUS_CODES,
  deliverableStatusProblem,
  endingSoon,
  INBOX_STATUSES,
  isOpenStage,
  parseDeliverableLines,
  revisionsOverLimit,
  rightsStatus,
  stageAfterActivity,
  TASK_ACTIONS,
  TASK_STATUSES,
  taskBucket,
  taskVisible,
  TODAY_BUCKETS,
  USER_ACTIVITY_KINDS,
} from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { dateIn } from '../../lib/dates';
import { rupees } from './common';

// Workspace rules (BUILD_SPEC §7): every allowed and every refused transition, calendar maths, Today buckets.

describe('deal stages', () => {
  const open = ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'] as const;
  it('allows exactly the documented transitions', () => {
    const allowed: string[] = [];
    for (const from of DEAL_STAGES)
      for (const action of DEAL_ACTIONS)
        for (const to of DEAL_STAGES) if (canDealTransition(from, action, to)) allowed.push(`${from} ${action} ${to}`);
    const expected = [
      ...open.flatMap((f) => open.filter((t) => t !== f).map((t) => `${f} MOVE ${t}`)),
      ...open.map((f) => `${f} WIN WON`),
      ...open.map((f) => `${f} LOSE LOST`),
      ...open.map((t) => `LOST REOPEN ${t}`),
    ];
    expect(allowed.sort()).toEqual(expected.sort());
    expect(allowed).toHaveLength(24);
  });
  it('won is terminal and lost only reopens', () => {
    for (const a of DEAL_ACTIONS) for (const to of DEAL_STAGES) expect(canDealTransition('WON', a, to)).toBe(false);
    expect(canDealTransition('LOST', 'MOVE', 'TALKING')).toBe(false);
    expect(canDealTransition('LOST', 'WIN', 'WON')).toBe(false);
  });
  it('isOpenStage', () => {
    expect(DEAL_STAGES.filter(isOpenStage)).toEqual(open);
  });
  it('logging moves Lead to Pitched, and "They replied" to Talking', () => {
    for (const k of USER_ACTIVITY_KINDS) {
      expect(stageAfterActivity('LEAD', k)).toBe(k === 'THEY_REPLIED' ? 'TALKING' : 'PITCHED');
      expect(stageAfterActivity('PITCHED', k)).toBe(k === 'THEY_REPLIED' ? 'TALKING' : 'PITCHED');
      expect(stageAfterActivity('TALKING', k)).toBe('TALKING');
      expect(stageAfterActivity('NEGOTIATING', k)).toBe('NEGOTIATING');
    }
    expect(stageAfterActivity('LEAD', 'FOLLOW_UP')).toBe('PITCHED');
    expect(stageAfterActivity('NEGOTIATING', 'FOLLOW_UP')).toBe('NEGOTIATING');
  });
});

describe('win request', () => {
  it('a zero fee needs a barter item', () => {
    expect(DealWinRequest.safeParse({ version: 1, agreedFeePaise: 0 }).success).toBe(false);
    expect(DealWinRequest.safeParse({ version: 1, agreedFeePaise: 0, barterItem: 'Phone' }).success).toBe(true);
  });
  it('defaults match the modal', () => {
    const r = DealWinRequest.parse({ version: 1, agreedFeePaise: 1_500_000 });
    expect(r).toMatchObject({ advancePct: 50, usageMonths: 3, usageScope: 'Organic on their pages', deliverables: '' });
  });
});

describe('inbox', () => {
  it('only a new enquiry can be answered, once', () => {
    const allowed: string[] = [];
    for (const from of INBOX_STATUSES)
      for (const a of ['ACCEPT', 'DECLINE', 'REPORT'] as const)
        for (const to of INBOX_STATUSES) if (canInboxTransition(from, a, to)) allowed.push(`${from} ${a} ${to}`);
    expect(allowed.sort()).toEqual(['NEW ACCEPT ACCEPTED', 'NEW DECLINE DECLINED', 'NEW REPORT REPORTED']);
  });
});

describe('collaborations and deliverables', () => {
  it('any different collaboration status is allowed', () => {
    for (const a of COLLAB_STATUS_CODES)
      for (const b of COLLAB_STATUS_CODES) expect(canCollabStatus(a, b)).toBe(a !== b);
  });
  it('deliverable changes move the collaboration along', () => {
    for (const to of DELIVERABLE_STATUS_CODES)
      expect(collabStatusAfterDeliverable('NOT_STARTED', to)).toBe(to === 'TO_DO' ? null : 'IN_PRODUCTION');
    expect(collabStatusAfterDeliverable('WAITING_ON_BRAND', 'CHANGES_REQUESTED')).toBe('IN_PRODUCTION');
    expect(collabStatusAfterDeliverable('WAITING_ON_BRAND', 'APPROVED')).toBeNull();
    expect(collabStatusAfterDeliverable('COMPLETED', 'CHANGES_REQUESTED')).toBeNull();
  });
  it('published needs the live link', () => {
    expect(deliverableStatusProblem('PUBLISHED', null)).toBe('LIVE_URL_REQUIRED');
    expect(deliverableStatusProblem('PUBLISHED', 'https://instagram.com/p/x')).toBeNull();
    for (const s of DELIVERABLE_STATUS_CODES.filter((x) => x !== 'PUBLISHED'))
      expect(deliverableStatusProblem(s, null)).toBeNull();
  });
  it('revisions over the limit warn', () => {
    expect(revisionsOverLimit(1, 1)).toBe(false);
    expect(revisionsOverLimit(2, 1)).toBe(true);
    expect(revisionsOverLimit(1, 0)).toBe(true);
  });
  it('parses deliverable lines', () => {
    expect(parseDeliverableLines('2 x Reel\n1 × Story\n\n Static post \n3x Carousel')).toEqual([
      { title: 'Reel', quantity: 2 },
      { title: 'Story', quantity: 1 },
      { title: 'Static post', quantity: 1 },
      { title: 'Carousel', quantity: 3 },
    ]);
    expect(parseDeliverableLines('')).toEqual([{ title: 'First deliverable', quantity: 1 }]);
    expect(parseDeliverableLines('0 x Reel')).toEqual([{ title: '0 x Reel', quantity: 1 }]);
    expect(parseDeliverableLines('500 x Reel')).toEqual([{ title: '500 x Reel', quantity: 1 }]);
    expect(parseDeliverableLines('x'.repeat(300))[0]?.title).toHaveLength(120);
  });
});

describe('calendar maths', () => {
  it('adds calendar months, clamping to the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-05-10', 0)).toBe('2026-05-10');
    expect(addMonths('2026-05-10', 12)).toBe('2027-05-10');
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
  });
  it('adds calendar days across months and years', () => {
    expect(addCalendarDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('usage-rights status uses the 45-day window', () => {
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-05-31')).toBe('STARTS_LATER');
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-06-01')).toBe('ACTIVE');
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-07-18')).toBe('ACTIVE'); // 45 days left
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-07-19')).toBe('ENDING_SOON'); // 44 days left
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-09-01')).toBe('ENDING_SOON');
    expect(rightsStatus('2026-06-01', '2026-09-01', '2026-09-02')).toBe('EXPIRED');
  });
  it('exclusivity ending soon', () => {
    expect(endingSoon(null, '2026-01-01')).toBe(false);
    expect(endingSoon('2026-01-10', '2026-01-01')).toBe(true);
    expect(endingSoon('2025-12-31', '2026-01-01')).toBe(false);
    expect(endingSoon('2026-03-01', '2026-01-01')).toBe(false);
  });
  it('money text', () => {
    expect(rupees(1_250_000)).toBe('₹12,500');
    expect(rupees(10_000_000_00)).toBe('₹1,00,00,000');
  });
});

describe('tasks and Today', () => {
  it('allows exactly the documented task transitions', () => {
    const allowed: string[] = [];
    for (const from of TASK_STATUSES)
      for (const a of TASK_ACTIONS)
        for (const to of TASK_STATUSES) if (canTaskTransition(from, a, to)) allowed.push(`${from} ${a} ${to}`);
    expect(allowed.sort()).toEqual(
      [
        'OPEN COMPLETE DONE',
        'OPEN SNOOZE SNOOZED',
        'OPEN DISMISS DISMISSED',
        'SNOOZED COMPLETE DONE',
        'SNOOZED SNOOZE SNOOZED',
        'SNOOZED DISMISS DISMISSED',
        'SNOOZED REOPEN OPEN',
        'DONE REOPEN OPEN',
        'DISMISSED REOPEN OPEN',
      ].sort()
    );
  });
  it('buckets by due date relative to today', () => {
    const t = '2026-12-14';
    expect(taskBucket({ kind: 'FOLLOW_UP', dueOn: '2026-12-13' }, t)).toBe('OVERDUE');
    expect(taskBucket({ kind: 'FOLLOW_UP', dueOn: t }, t)).toBe('TODAY');
    expect(taskBucket({ kind: 'DELIVERABLE', dueOn: '2026-12-21' }, t)).toBe('NEXT_7_DAYS');
    expect(taskBucket({ kind: 'DELIVERABLE', dueOn: '2026-12-22' }, t)).toBe('LATER');
    expect(taskBucket({ kind: 'ENQUIRY', dueOn: '2026-01-01' }, t)).toBe('NEW_FOR_YOU');
    expect(taskBucket({ kind: 'WAITING', dueOn: null }, t)).toBe('WAITING');
    expect(taskBucket({ kind: 'MANUAL', dueOn: null }, t)).toBe('NO_DATE');
  });
  it('the same instant is a different "today" in different timezones', () => {
    const at = new Date('2026-12-14T20:00:00Z');
    const kolkata = dateIn('Asia/Kolkata', at); // 01:30 on the 15th
    const la = dateIn('America/Los_Angeles', at); // 12:00 on the 14th
    expect(kolkata).toBe('2026-12-15');
    expect(la).toBe('2026-12-14');
    const task = { kind: 'FOLLOW_UP' as const, dueOn: '2026-12-14' };
    expect(taskBucket(task, kolkata)).toBe('OVERDUE');
    expect(taskBucket(task, la)).toBe('TODAY');
  });
  it('snoozed tasks come back on their date', () => {
    expect(taskVisible({ status: 'OPEN', snoozedUntil: null }, '2026-12-14')).toBe(true);
    expect(taskVisible({ status: 'SNOOZED', snoozedUntil: '2026-12-15' }, '2026-12-14')).toBe(false);
    expect(taskVisible({ status: 'SNOOZED', snoozedUntil: '2026-12-14' }, '2026-12-14')).toBe(true);
    expect(taskVisible({ status: 'DONE', snoozedUntil: null }, '2026-12-14')).toBe(false);
    expect(taskVisible({ status: 'DISMISSED', snoozedUntil: null }, '2026-12-14')).toBe(false);
  });
  it('ranges show nested sets of buckets', () => {
    expect(bucketsFor('today')).toEqual(['OVERDUE', 'TODAY', 'NEW_FOR_YOU']);
    expect(bucketsFor('all')).toEqual(TODAY_BUCKETS);
    for (const b of bucketsFor('today')) expect(bucketsFor('week')).toContain(b);
    expect(bucketsFor('week')).not.toContain('LATER');
  });
});
