import {
  AdminAuditPage,
  AdminAuditQuery,
  AdminCategoryList,
  AdminCreatorDetail,
  AdminCreatorListQuery,
  AdminCreatorPage,
  AdminEmailLogPage,
  AdminEmailLogQuery,
  AdminEmailPreview,
  AdminEmailQueued,
  AdminEmailTemplateList,
  AdminFeatureFlag,
  AdminFeatureFlagList,
  AdminFeatureInterest,
  AdminFeedbackPage,
  AdminGuidelines,
  AdminHealth,
  AdminInboxQuery,
  AdminInviteCodeListQuery,
  AdminInviteCodePage,
  AdminInsights,
  AdminLocationList,
  AdminLoginEvents,
  AdminMessageTemplates,
  AdminOverview,
  AdminOverviewQuery,
  AdminReport,
  AdminReportListQuery,
  AdminReportPage,
  AdminRubric,
  AdminSearchQuery,
  AdminSearchResults,
  AdminSetupCallPage,
  AdminStaffList,
  AdminStaffMember,
  AdminStaffSessions,
  CreatorNoteRequest,
  FeatureFlagPatch,
  FoundingBadgeRequest,
  InviteCodeCreateRequest,
  InviteCodesCreated,
  GuidelinesPut,
  LocationPatchRequest,
  MessageTemplatePut,
  NetworkSettingsDto,
  NetworkSettingsPatch,
  OptionCreateRequest,
  OptionPatchRequest,
  OwnershipCheckRequest,
  PlatformRules,
  PlatformRulesPatch,
  ProfileHideRequest,
  ProfileRestoreRequest,
  ReinstateRequest,
  ReportDismissRequest,
  RetentionPolicy,
  RevokedCount,
  RubricPutRequest,
  SafetyCaseCreateRequest,
  SafetyCaseDetail,
  SafetyCaseListQuery,
  SafetyCasePage,
  SafetyCasePatch,
  SafetyDecisionRequest,
  StaffInviteRequest,
  StaffInviteResponse,
  StaffPatchRequest,
  SuspendRequest,
  type Permission,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { AppError } from '../../lib/errors';
import { err, requestMeta, uuidParam } from '../../lib/params';
import { route, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { InviteService } from '../invites/service';
import type { FlagService } from '../platform/flags';
import type { AdminCreatorService } from './creators';
import type { OpsService } from './ops';
import type { SafetyService } from './safety';
import type { SettingsService } from './settings';
import type { TeamService } from './team';

// Admin console routes added in P7 (FRONTEND_CONTRACT §7.3; ADR-017). Permissions follow the admin panel's map
// (Q1); step-up (password + code within 5 minutes, ADR-009.8) guards suspension, the creators export, staff
// invitations and role changes.

export interface AdminOpsServices {
  creators: AdminCreatorService;
  safety: SafetyService;
  ops: OpsService;
  team: TeamService;
  settings: SettingsService;
  invites: InviteService;
  flags: FlagService;
}

const A = '/api/v1/admin';
const V = err(400, 'Validation failed');
const F = err(403, 'FORBIDDEN');
const NF = err(404, 'NOT_FOUND');
const VC = err(409, 'VERSION_CONFLICT');
const IT = err(422, 'INVALID_TRANSITION');
const SU = err(403, 'FORBIDDEN or STEP_UP_REQUIRED');
const ok = (schema: z.ZodType, description = 'OK') => ({ status: 200, description, schema });
const staffOf = (c: { staff: StaffAuth | null }) => c.staff as StaffAuth;
const adm =
  (tag: string, permission: Permission, stepUp = false) =>
  <B = undefined, Q = undefined>(
    s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth' | 'permission'>
  ): RouteSpec =>
    route<B, Q>({
      ...s,
      tags: [tag],
      auth: 'staff',
      permission,
      ...(stepUp ? { stepUp: true } : {}),
      responses: [...s.responses, stepUp ? SU : F],
    });
const templateKind = (v: string | undefined): 'REJECTION' | 'INFO_REQUEST' => {
  if (v === 'REJECTION' || v === 'INFO_REQUEST') return v;
  throw new AppError('NOT_FOUND');
};

export function adminOpsRoutes(get: () => AdminOpsServices): RouteSpec[] {
  const cr = () => get().creators;
  const sf = () => get().safety;
  const op = () => get().ops;
  const tm = () => get().team;
  const st = () => get().settings;
  const overview = adm('Admin: overview', 'view');
  const creatorsRead = adm('Admin: creators', 'review');
  const creatorsAdmin = adm('Admin: creators', 'admin');
  const creatorsSuspend = adm('Admin: creators', 'admin', true);
  const creatorsExport = adm('Admin: creators', 'export', true);
  const safety = adm('Admin: trust and safety', 'safety');
  const platform = adm('Admin: platform', 'admin');
  const team = adm('Admin: team', 'super');
  const teamStepUp = adm('Admin: team', 'super', true);
  const settings = adm('Admin: settings', 'admin');
  const inbox = adm('Admin: inboxes', 'review');

  return [
    // ---- overview, search, insights, health ----
    overview<undefined, z.infer<typeof AdminOverviewQuery>>({
      method: 'get',
      path: `${A}/overview`,
      operationId: 'getAdminOverview',
      summary: 'Activity in the range, backlog now, what needs attention, funnels, supply and demand. All counted now.',
      query: AdminOverviewQuery,
      responses: [ok(AdminOverview), V],
      handler: async (c) => {
        c.res.json(await op().overview(c.query));
      },
    }),
    overview<undefined, z.infer<typeof AdminSearchQuery>>({
      method: 'get',
      path: `${A}/search`,
      operationId: 'searchAdmin',
      summary: 'Command palette: applications, creators, enquiries and cases this staff member may see.',
      query: AdminSearchQuery,
      responses: [ok(AdminSearchResults), V],
      handler: async (c) => {
        c.res.json(await op().search(c.query.q, staffOf(c)));
      },
    }),
    platform({
      method: 'get',
      path: `${A}/insights`,
      operationId: 'getAdminInsights',
      summary: 'Supply and demand by category, approval rates, review backlog age. Never ranks creators by followers.',
      responses: [ok(AdminInsights)],
      handler: async (c) => {
        c.res.json(await op().insights());
      },
    }),
    platform({
      method: 'get',
      path: `${A}/health`,
      operationId: 'getAdminHealth',
      summary: 'System health measured now; UNKNOWN where nothing is measured (Q27).',
      responses: [ok(AdminHealth)],
      handler: async (c) => {
        c.res.json(await op().health());
      },
    }),

    // ---- creators ----
    creatorsRead<undefined, z.infer<typeof AdminCreatorListQuery>>({
      method: 'get',
      path: `${A}/creators`,
      operationId: 'listCreatorsAdmin',
      summary:
        'Creators (all, published, in review, setup pending, featured, suspended), newest first; search by name, link or id.',
      query: AdminCreatorListQuery,
      responses: [ok(AdminCreatorPage), V],
      handler: async (c) => {
        c.res.json(await cr().list(c.query));
      },
    }),
    creatorsExport({
      method: 'get',
      path: `${A}/creators/export.csv`,
      operationId: 'exportCreatorsCsv',
      summary:
        'Creators CSV (export permission and step-up): id, name, link, category, city, profile and account status. Audited.',
      responses: [{ status: 200, description: 'CSV (text/csv)' }],
      handler: async (c) => {
        const csv = await cr().exportCsv(staffOf(c), requestMeta(c));
        c.res
          .status(200)
          .set({
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="grovyn-creators.csv"',
          })
          .send(csv);
      },
    }),
    creatorsRead({
      method: 'get',
      path: `${A}/creators/{id}`,
      operationId: 'getCreatorAdmin',
      summary: 'Creator drawer: account, ownership checks, application, history, notes.',
      responses: [ok(AdminCreatorDetail), NF],
      handler: async (c) => {
        c.res.json(await cr().detail(uuidParam(c)));
      },
    }),
    creatorsAdmin<z.infer<typeof FoundingBadgeRequest>>({
      method: 'put',
      path: `${A}/creators/{id}/founding-badge`,
      operationId: 'setFoundingBadge',
      summary: 'Grant or remove the Founding Creator badge (Q13: a staff decision, with a reason). Audited.',
      body: FoundingBadgeRequest,
      responses: [ok(AdminCreatorDetail), V, NF],
      handler: async (c) => {
        c.res.json(await cr().foundingBadge(uuidParam(c), c.body.granted, c.body.reason, staffOf(c), requestMeta(c)));
      },
    }),
    creatorsSuspend<z.infer<typeof SuspendRequest>>({
      method: 'post',
      path: `${A}/creators/{id}/suspend`,
      operationId: 'suspendCreator',
      summary:
        'Suspend the account (step-up): sessions end, the profile is hidden, the creator is emailed the reason. Audited.',
      body: SuspendRequest,
      responses: [ok(AdminCreatorDetail), V, NF, IT],
      handler: async (c) => {
        c.res.json(await cr().suspend(uuidParam(c), c.body.reason, staffOf(c), requestMeta(c)));
      },
    }),
    creatorsAdmin<z.infer<typeof ReinstateRequest>>({
      method: 'post',
      path: `${A}/creators/{id}/reinstate`,
      operationId: 'reinstateCreator',
      summary: 'Lift a suspension. Audited.',
      body: ReinstateRequest,
      responses: [ok(AdminCreatorDetail), V, NF, IT],
      handler: async (c) => {
        c.res.json(await cr().reinstate(uuidParam(c), c.body.reason, staffOf(c), requestMeta(c)));
      },
    }),
    creatorsRead<z.infer<typeof CreatorNoteRequest>>({
      method: 'post',
      path: `${A}/creators/{id}/notes`,
      operationId: 'addCreatorNote',
      summary: 'Add an internal note about a creator.',
      body: CreatorNoteRequest,
      responses: [ok(AdminCreatorDetail), V, NF],
      handler: async (c) => {
        c.res.json(await cr().addNote(uuidParam(c), c.body.body, staffOf(c)));
      },
    }),
    creatorsAdmin<z.infer<typeof OwnershipCheckRequest>>({
      method: 'post',
      path: `${A}/social-accounts/{id}/ownership-check`,
      operationId: 'recordOwnershipCheck',
      summary:
        'Record a real ownership check of a social link (method and what you saw). Never about follower counts. Audited.',
      body: OwnershipCheckRequest,
      responses: [ok(AdminCreatorDetail), V, NF],
      handler: async (c) => {
        c.res.json(await cr().ownershipCheck(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),
    creatorsAdmin({
      method: 'delete',
      path: `${A}/social-accounts/{id}/ownership-check`,
      operationId: 'removeOwnershipCheck',
      summary: 'Remove a recorded ownership check (back to "Added by creator"). Audited.',
      responses: [ok(AdminCreatorDetail), NF],
      handler: async (c) => {
        c.res.json(await cr().removeOwnershipCheck(uuidParam(c), staffOf(c), requestMeta(c)));
      },
    }),
    creatorsAdmin<z.infer<typeof ProfileHideRequest>>({
      method: 'post',
      path: `${A}/profiles/{id}/hide`,
      operationId: 'hideProfile',
      summary: 'Take a profile down (HIDDEN_BY_ADMIN) with a reason the creator is emailed. Audited.',
      body: ProfileHideRequest,
      responses: [ok(AdminCreatorDetail), V, NF, VC, IT],
      handler: async (c) => {
        c.res.json(await cr().hide(uuidParam(c), c.body.version, c.body.reason, staffOf(c), requestMeta(c)));
      },
    }),
    creatorsAdmin<z.infer<typeof ProfileRestoreRequest>>({
      method: 'post',
      path: `${A}/profiles/{id}/restore`,
      operationId: 'restoreProfile',
      summary: 'Lift a take-down: back to Published if it was ever approved, else to Draft. Audited.',
      body: ProfileRestoreRequest,
      responses: [ok(AdminCreatorDetail), V, NF, VC, IT],
      handler: async (c) => {
        c.res.json(await cr().restore(uuidParam(c), c.body.version, c.body.reason, staffOf(c), requestMeta(c)));
      },
    }),

    // ---- trust and safety ----
    safety<undefined, z.infer<typeof AdminReportListQuery>>({
      method: 'get',
      path: `${A}/reports`,
      operationId: 'listReports',
      summary: 'Reports from creators and visitors, newest first.',
      query: AdminReportListQuery,
      responses: [ok(AdminReportPage), V],
      handler: async (c) => {
        c.res.json(await sf().listReports(c.query));
      },
    }),
    safety<z.infer<typeof ReportDismissRequest>>({
      method: 'post',
      path: `${A}/reports/{id}/dismiss`,
      operationId: 'dismissReport',
      summary: 'Dismiss a report that is not part of a case, with a note. Audited.',
      body: ReportDismissRequest,
      responses: [ok(AdminReport), V, NF, IT],
      handler: async (c) => {
        c.res.json(await sf().dismissReport(uuidParam(c), c.body.note, staffOf(c), requestMeta(c)));
      },
    }),
    safety<undefined, z.infer<typeof SafetyCaseListQuery>>({
      method: 'get',
      path: `${A}/safety-cases`,
      operationId: 'listSafetyCases',
      summary: 'Cases: open (open, investigating, appealed), closed or all.',
      query: SafetyCaseListQuery,
      responses: [ok(SafetyCasePage), V],
      handler: async (c) => {
        c.res.json(await sf().listCases(c.query));
      },
    }),
    safety<z.infer<typeof SafetyCaseCreateRequest>>({
      method: 'post',
      path: `${A}/safety-cases`,
      operationId: 'createSafetyCase',
      summary: 'Open a case, optionally from reports (they join the case). Audited.',
      body: SafetyCaseCreateRequest,
      responses: [{ status: 201, description: 'Created', schema: SafetyCaseDetail }, V],
      handler: async (c) => {
        c.res.status(201).json(await sf().createCase(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    safety({
      method: 'get',
      path: `${A}/safety-cases/{id}`,
      operationId: 'getSafetyCase',
      summary: 'One case with its reports, evidence and decision.',
      responses: [ok(SafetyCaseDetail), NF],
      handler: async (c) => {
        c.res.json(await sf().getCase(uuidParam(c)));
      },
    }),
    safety<z.infer<typeof SafetyCasePatch>>({
      method: 'patch',
      path: `${A}/safety-cases/{id}`,
      operationId: 'updateSafetyCase',
      summary: 'Owner, status (investigating, appealed), severity, more evidence. Audited.',
      body: SafetyCasePatch,
      responses: [ok(SafetyCaseDetail), V, NF, VC, IT],
      handler: async (c) => {
        c.res.json(await sf().patchCase(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),
    safety<z.infer<typeof SafetyDecisionRequest>>({
      method: 'post',
      path: `${A}/safety-cases/{id}/decision`,
      operationId: 'decideSafetyCase',
      summary:
        'Record the decision with a reason (≥10 characters) and apply it: warning email, make a piece of work private, take the profile down, suspend the account (needs step-up), or block a brand email. Audited.',
      body: SafetyDecisionRequest,
      responses: [ok(SafetyCaseDetail), V, NF, VC, IT, err(403, 'STEP_UP_REQUIRED (suspension)')],
      handler: async (c) => {
        c.res.json(await sf().decide(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),

    // ---- emails and audit ----
    platform<undefined, z.infer<typeof AdminEmailLogQuery>>({
      method: 'get',
      path: `${A}/email-log`,
      operationId: 'listEmailLog',
      summary: 'Email delivery log, newest first (addresses masked).',
      query: AdminEmailLogQuery,
      responses: [ok(AdminEmailLogPage), V],
      handler: async (c) => {
        c.res.json(await op().emailLog(c.query));
      },
    }),
    platform({
      method: 'post',
      path: `${A}/email-log/{id}/retry`,
      operationId: 'retryEmail',
      summary: 'Queue a failed email again. The answer is QUEUED; the log shows the real result once the worker tries.',
      responses: [ok(AdminEmailQueued), NF, IT],
      handler: async (c) => {
        c.res.json(await op().retryEmail(uuidParam(c), staffOf(c), requestMeta(c)));
      },
    }),
    platform({
      method: 'get',
      path: `${A}/email-templates`,
      operationId: 'listEmailTemplates',
      summary: 'Email templates with their versions (wording lives in code and changes through review).',
      responses: [ok(AdminEmailTemplateList)],
      handler: (c) => {
        c.res.json(op().templates());
      },
    }),
    platform({
      method: 'get',
      path: `${A}/email-templates/{key}/preview`,
      operationId: 'previewEmailTemplate',
      summary: 'A template rendered with sample values.',
      responses: [ok(AdminEmailPreview), NF],
      handler: (c) => {
        c.res.json(op().preview(c.params.key ?? ''));
      },
    }),
    platform({
      method: 'post',
      path: `${A}/email-templates/{key}/test`,
      operationId: 'sendTestEmail',
      summary: '"Send test to me": the template with sample values, queued to your own address.',
      responses: [ok(AdminEmailQueued), NF, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        c.res.json(await op().testSend(c.params.key ?? '', staffOf(c), requestMeta(c)));
      },
    }),
    platform<undefined, z.infer<typeof AdminAuditQuery>>({
      method: 'get',
      path: `${A}/audit-log`,
      operationId: 'listAuditLog',
      summary:
        'Append-only audit log, newest first, with cursor paging. Never contains passwords, tokens or documents.',
      query: AdminAuditQuery,
      responses: [ok(AdminAuditPage), V],
      handler: async (c) => {
        c.res.json(await op().auditLog(c.query));
      },
    }),

    // ---- team ----
    team({
      method: 'get',
      path: `${A}/staff`,
      operationId: 'listStaff',
      summary: 'Team members, roles, authenticator, last sign-in, active sessions.',
      responses: [ok(AdminStaffList)],
      handler: async (c) => {
        c.res.json(await tm().list());
      },
    }),
    teamStepUp<z.infer<typeof StaffInviteRequest>>({
      method: 'post',
      path: `${A}/staff/invitations`,
      operationId: 'inviteStaff',
      summary:
        'Invite a team member (step-up): a one-time link to set a password and connect an authenticator app. Audited.',
      body: StaffInviteRequest,
      responses: [
        { status: 201, description: 'Invitation emailed (queued)', schema: StaffInviteResponse },
        V,
        err(409, 'ACCOUNT_EXISTS'),
      ],
      handler: async (c) => {
        c.res.status(201).json(await tm().invite(c.body, staffOf(c)));
      },
    }),
    teamStepUp<z.infer<typeof StaffPatchRequest>>({
      method: 'patch',
      path: `${A}/staff/{id}`,
      operationId: 'updateStaff',
      summary: 'Change roles or suspend / reactivate (step-up). There is always one active super admin. Audited.',
      body: StaffPatchRequest,
      responses: [ok(AdminStaffMember), V, NF, err(422, 'INVALID_TRANSITION or LAST_SUPER_ADMIN')],
      handler: async (c) => {
        c.res.json(await tm().patch(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),
    team({
      method: 'get',
      path: `${A}/staff/{id}/sessions`,
      operationId: 'listStaffSessions',
      summary: "A member's signed-in sessions.",
      responses: [ok(AdminStaffSessions), NF],
      handler: async (c) => {
        c.res.json(await tm().sessions(uuidParam(c), staffOf(c).sessionId));
      },
    }),
    team({
      method: 'delete',
      path: `${A}/staff/{id}/sessions/{sid}`,
      operationId: 'revokeStaffSession',
      summary: 'Sign one session out. Audited.',
      responses: [ok(AdminStaffSessions), NF],
      handler: async (c) => {
        c.res.json(await tm().revokeSession(uuidParam(c), uuidParam(c, 'sid'), staffOf(c), requestMeta(c)));
      },
    }),
    team({
      method: 'post',
      path: `${A}/staff/{id}/sessions/revoke-all`,
      operationId: 'revokeAllStaffSessions',
      summary: 'Sign out everywhere (keeps your own current session). Audited.',
      responses: [ok(RevokedCount), NF],
      handler: async (c) => {
        c.res.json(await tm().revokeAll(uuidParam(c), staffOf(c), requestMeta(c)));
      },
    }),
    team({
      method: 'get',
      path: `${A}/login-events`,
      operationId: 'listStaffLoginEvents',
      summary: 'Recent console sign-ins, successful and failed.',
      responses: [ok(AdminLoginEvents)],
      handler: async (c) => {
        c.res.json(await tm().loginEvents());
      },
    }),

    // ---- settings ----
    settings({
      method: 'get',
      path: `${A}/categories`,
      operationId: 'listCategoriesAdmin',
      summary: 'Categories and subcategories, active or not.',
      responses: [ok(AdminCategoryList)],
      handler: async (c) => {
        c.res.json(await st().categories());
      },
    }),
    settings<z.infer<typeof OptionCreateRequest>>({
      method: 'post',
      path: `${A}/categories`,
      operationId: 'addCategory',
      summary: 'Add a category. The landing forms match by label, so use the exact wording creators will see. Audited.',
      body: OptionCreateRequest,
      responses: [{ status: 201, description: 'Created', schema: AdminCategoryList }, V],
      handler: async (c) => {
        c.res.status(201).json(await st().addCategory(c.body.label, staffOf(c), requestMeta(c)));
      },
    }),
    settings<z.infer<typeof OptionPatchRequest>>({
      method: 'patch',
      path: `${A}/categories/{id}`,
      operationId: 'updateCategory',
      summary: 'Rename, switch on or off, reorder. Audited.',
      body: OptionPatchRequest,
      responses: [ok(AdminCategoryList), V, NF],
      handler: async (c) => {
        c.res.json(await st().patchCategory(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings<z.infer<typeof OptionCreateRequest>>({
      method: 'post',
      path: `${A}/categories/{id}/subcategories`,
      operationId: 'addSubcategory',
      summary: 'Add a subcategory. Audited.',
      body: OptionCreateRequest,
      responses: [{ status: 201, description: 'Created', schema: AdminCategoryList }, V, NF],
      handler: async (c) => {
        c.res.status(201).json(await st().addSubcategory(uuidParam(c), c.body.label, staffOf(c), requestMeta(c)));
      },
    }),
    settings<z.infer<typeof OptionPatchRequest>>({
      method: 'patch',
      path: `${A}/subcategories/{id}`,
      operationId: 'updateSubcategory',
      summary: 'Rename, switch on or off, reorder. Audited.',
      body: OptionPatchRequest,
      responses: [ok(AdminCategoryList), V, NF],
      handler: async (c) => {
        c.res.json(await st().patchSubcategory(uuidParam(c), c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'get',
      path: `${A}/locations`,
      operationId: 'listLocationsAdmin',
      summary: 'Districts and whether they are shown in forms.',
      responses: [ok(AdminLocationList)],
      handler: async (c) => {
        c.res.json(await st().locations());
      },
    }),
    settings<z.infer<typeof LocationPatchRequest>>({
      method: 'patch',
      path: `${A}/locations/{id}`,
      operationId: 'updateLocation',
      summary: 'Show or hide a district in forms. Audited.',
      body: LocationPatchRequest,
      responses: [ok(AdminLocationList), V, NF],
      handler: async (c) => {
        c.res.json(await st().patchLocation(uuidParam(c), c.body.shownInForms, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'get',
      path: `${A}/review-rubric`,
      operationId: 'getReviewRubric',
      summary: 'The application review checklist.',
      responses: [ok(AdminRubric)],
      handler: async (c) => {
        c.res.json(await st().rubric());
      },
    }),
    settings<z.infer<typeof RubricPutRequest>>({
      method: 'put',
      path: `${A}/review-rubric`,
      operationId: 'putReviewRubric',
      summary: 'Replace the checklist (kept items keep their key; removed items retire). Audited.',
      body: RubricPutRequest,
      responses: [ok(AdminRubric), V],
      handler: async (c) => {
        c.res.json(await st().putRubric(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    // Reviewers read them to reject or ask for information; only admins change them (ADR-019).
    adm('Admin: settings', 'review')({
      method: 'get',
      path: `${A}/message-templates`,
      operationId: 'listMessageTemplates',
      summary: 'Rejection messages and information-request starters.',
      responses: [ok(AdminMessageTemplates)],
      handler: async (c) => {
        c.res.json(await st().templates());
      },
    }),
    settings<z.infer<typeof MessageTemplatePut>>({
      method: 'put',
      path: `${A}/message-templates/{kind}/{key}`,
      operationId: 'putMessageTemplate',
      summary: 'Edit one message template (kind REJECTION or INFO_REQUEST). Audited.',
      body: MessageTemplatePut,
      responses: [ok(AdminMessageTemplates), V, NF],
      handler: async (c) => {
        c.res.json(
          await st().putTemplate(templateKind(c.params.kind), c.params.key ?? '', c.body, staffOf(c), requestMeta(c))
        );
      },
    }),
    settings({
      method: 'get',
      path: `${A}/guidelines`,
      operationId: 'getGuidelines',
      summary: 'Community guidelines text.',
      responses: [ok(AdminGuidelines)],
      handler: async (c) => {
        c.res.json(await st().guidelines());
      },
    }),
    settings<z.infer<typeof GuidelinesPut>>({
      method: 'put',
      path: `${A}/guidelines`,
      operationId: 'putGuidelines',
      summary: 'Replace the guidelines. Audited.',
      body: GuidelinesPut,
      responses: [ok(AdminGuidelines), V, VC],
      handler: async (c) => {
        c.res.json(await st().putGuidelines(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'get',
      path: `${A}/platform-rules`,
      operationId: 'getPlatformRules',
      summary:
        'Profile check before going public, reapply cooldown, deletion grace, export link and privacy target days.',
      responses: [ok(PlatformRules)],
      handler: async (c) => {
        c.res.json(await st().rules());
      },
    }),
    settings<z.infer<typeof PlatformRulesPatch>>({
      method: 'patch',
      path: `${A}/platform-rules`,
      operationId: 'updatePlatformRules',
      summary: 'Change the rules, with a reason. The 18+ check is always on (Q28). Audited.',
      body: PlatformRulesPatch,
      responses: [ok(PlatformRules), V, VC],
      handler: async (c) => {
        c.res.json(await st().patchRules(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'get',
      path: `${A}/network-settings`,
      operationId: 'getNetworkSettings',
      summary: 'Daily request limits, decline cooldown, collaboration request expiry.',
      responses: [ok(NetworkSettingsDto)],
      handler: async (c) => {
        c.res.json(await st().network());
      },
    }),
    settings<z.infer<typeof NetworkSettingsPatch>>({
      method: 'patch',
      path: `${A}/network-settings`,
      operationId: 'updateNetworkSettings',
      summary: 'Change network limits, with a reason. Audited.',
      body: NetworkSettingsPatch,
      responses: [ok(NetworkSettingsDto), V, VC],
      handler: async (c) => {
        c.res.json(await st().patchNetwork(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'get',
      path: `${A}/retention-policy`,
      operationId: 'getRetentionPolicy',
      summary: 'Proposed retention periods (display only; counsel to confirm).',
      responses: [ok(RetentionPolicy)],
      handler: (c) => {
        c.res.json(st().retention());
      },
    }),
    settings({
      method: 'get',
      path: `${A}/feature-flags`,
      operationId: 'listFeatureFlags',
      summary: 'Feature flags and kill switches.',
      responses: [ok(AdminFeatureFlagList)],
      handler: async (c) => {
        c.res.json(await get().flags.list());
      },
    }),
    settings<z.infer<typeof FeatureFlagPatch>>({
      method: 'patch',
      path: `${A}/feature-flags/{key}`,
      operationId: 'updateFeatureFlag',
      summary:
        'Turn a flag or kill switch on or off (features may also list users who get it early), with a reason. Audited.',
      body: FeatureFlagPatch,
      responses: [ok(AdminFeatureFlag), V, NF, VC],
      handler: async (c) => {
        c.res.json(await get().flags.patch(c.params.key ?? '', c.body, staffOf(c), requestMeta(c)));
      },
    }),

    // ---- invite codes (closed beta, ADR-020) ----
    settings<undefined, z.infer<typeof AdminInviteCodeListQuery>>({
      method: 'get',
      path: `${A}/invite-codes`,
      operationId: 'listInviteCodes',
      summary: 'Invite codes, newest first, with status. The code itself is never shown after creation.',
      query: AdminInviteCodeListQuery,
      responses: [ok(AdminInviteCodePage), V],
      handler: async (c) => {
        c.res.json(await get().invites.list(c.query));
      },
    }),
    settings<z.infer<typeof InviteCodeCreateRequest>>({
      method: 'post',
      path: `${A}/invite-codes`,
      operationId: 'createInviteCodes',
      summary: 'Create one or more single-use invite codes. The plain codes are returned once. Audited.',
      body: InviteCodeCreateRequest,
      responses: [{ status: 201, description: 'Created', schema: InviteCodesCreated }, V],
      handler: async (c) => {
        c.res.status(201).json(await get().invites.create(c.body, staffOf(c), requestMeta(c)));
      },
    }),
    settings({
      method: 'post',
      path: `${A}/invite-codes/{id}/revoke`,
      operationId: 'revokeInviteCode',
      summary: 'Revoke an unused invite code. Audited.',
      responses: [ok(RevokedCount), NF, IT],
      handler: async (c) => {
        c.res.json(await get().invites.revoke(c.params.id ?? '', staffOf(c), requestMeta(c)));
      },
    }),

    // ---- inboxes (API only) ----
    inbox<undefined, z.infer<typeof AdminInboxQuery>>({
      method: 'get',
      path: `${A}/feedback`,
      operationId: 'listFeedback',
      summary: 'Feedback from creators, newest first (email only when they agreed to be contacted).',
      query: AdminInboxQuery,
      responses: [ok(AdminFeedbackPage), V],
      handler: async (c) => {
        c.res.json(await op().feedback(c.query));
      },
    }),
    inbox<undefined, z.infer<typeof AdminInboxQuery>>({
      method: 'get',
      path: `${A}/setup-call-requests`,
      operationId: 'listSetupCallRequests',
      summary: 'Setup call requests with the number to call.',
      query: AdminInboxQuery,
      responses: [ok(AdminSetupCallPage), V],
      handler: async (c) => {
        c.res.json(await op().setupCalls(c.query));
      },
    }),
    inbox({
      method: 'get',
      path: `${A}/feature-interest`,
      operationId: 'listFeatureInterestAdmin',
      summary: '"Notify me" counts per feature and the automations survey answers.',
      responses: [ok(AdminFeatureInterest)],
      handler: async (c) => {
        c.res.json(await op().featureInterest());
      },
    }),
  ];
}
