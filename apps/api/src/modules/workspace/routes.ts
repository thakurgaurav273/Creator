import {
  BarterPutRequest,
  BrandContactCreateRequest,
  BrandContactDto,
  BrandContactList,
  BrandContactUpdateRequest,
  BrandCreateRequest,
  BrandDetail,
  BrandDto,
  BrandList,
  BrandListQuery,
  BrandSummary,
  BrandUpdateRequest,
  CampaignMetricCreateRequest,
  CampaignMetricDto,
  CampaignMetricList,
  CampaignMetricUpdateRequest,
  CollaborationDetail,
  CollaborationList,
  CollaborationListQuery,
  CollaborationStatusRequest,
  CollaborationUpdateRequest,
  DealActivityCreateRequest,
  DealActivityList,
  DealCreateRequest,
  DealDetail,
  DealDto,
  DealFollowUpDoneRequest,
  DealList,
  DealListQuery,
  DealLoseRequest,
  DealPipeline,
  DealQuickRequest,
  DealReopenRequest,
  DealStageRequest,
  DealUpdateRequest,
  DealWinRequest,
  DealWinResponse,
  DeliverableCreateRequest,
  DeliverableDto,
  DeliverableList,
  DeliverableRevisionRequest,
  DeliverableStatusRequest,
  DeliverableStatusResponse,
  DeliverableUpdateRequest,
  ExclusivityPutRequest,
  InboxAcceptResponse,
  InboxDeclineRequest,
  InboxEnquiryDto,
  InboxEnquiryList,
  InboxQuery,
  InboxReportRequest,
  PlanCalendar,
  PlanCalendarQuery,
  PlanItemCreateRequest,
  PlanItemDto,
  PlanItemList,
  PlanItemUpdateRequest,
  PlanQuery,
  PlanToPortfolioRequest,
  PlanToPortfolioResponse,
  SetupCallCreateRequest,
  SetupCallResponse,
  SetupChecklist,
  TaskCreateRequest,
  TaskDto,
  TaskList,
  TaskListQuery,
  TaskSnoozeRequest,
  TaskUpdateRequest,
  TermsPutRequest,
  TodayQuery,
  TodayResponse,
  UsageRightsPutRequest,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, noContent, requestMeta, uuidParam } from '../../lib/params';
import { route, type ResponseSpec, type RouteSpec } from '../../lib/routes';
import type { BrandService } from './brands';
import type { CollaborationService } from './collaborations';
import type { DealService } from './deals';
import type { PlannerService } from './planner';
import type { TaskService } from './tasks';

// Workspace core routes (BUILD_SPEC §8): Today and tasks, deals, the routed-enquiry inbox, brands, collaborations
// and the content planner. All are the signed-in creator's own; another creator's id is a 404.

export interface WorkspaceServices {
  tasks: TaskService;
  brands: BrandService;
  deals: DealService;
  collaborations: CollaborationService;
  planner: PlannerService;
}

const V = err(400, 'Validation failed');
const NF = err(404, 'NOT_FOUND');
const VC = err(409, 'VERSION_CONFLICT (details.currentVersion)');
const IT = err(422, 'INVALID_TRANSITION');
const CLOSED = err(422, 'DEAL_CLOSED');
const REUSED = err(409, 'IDEMPOTENCY_KEY_REUSED');
const ok = (schema: z.ZodType, description = 'OK'): ResponseSpec => ({ status: 200, description, schema });
const created = (schema: z.ZodType): ResponseSpec => ({ status: 201, description: 'Created', schema });

const tagged =
  (tag: string) =>
  <B = undefined, Q = undefined>(s: Omit<RouteSpec<B, Q>, 'tags' | 'auth'>): RouteSpec =>
    route<B, Q>({ ...s, tags: [tag], auth: 'creator', responses: [...s.responses, err(401, 'UNAUTHENTICATED')] });

const ME = '/api/v1/me';

/** `s` is read only when a request arrives (OpenAPI generation passes a stub that throws). */
export function workspaceRoutes(s: () => WorkspaceServices): RouteSpec[] {
  const today = tagged('Today');
  const deals = tagged('Deals');
  const inbox = tagged('Enquiry inbox');
  const brands = tagged('Brands');
  const collabs = tagged('Collaborations');
  const planner = tagged('Planner');
  const taskVerbs = [
    ['complete', 'completeTask', 'Mark a task done.'],
    ['dismiss', 'dismissTask', 'Dismiss a task.'],
    ['reopen', 'reopenTask', 'Reopen a done or dismissed task.'],
  ] as const;

  return [
    // ---- Today, tasks, setup ----
    today({
      method: 'get',
      path: `${ME}/today`,
      operationId: 'getToday',
      summary: 'Today: task groups for a range in your timezone, active collaborations and profile strength.',
      query: TodayQuery,
      responses: [ok(TodayResponse), V],
      handler: async (c) => {
        c.res.json(await s().tasks.today(creatorUserId(c), c.query.range));
      },
    }),
    today({
      method: 'get',
      path: `${ME}/tasks`,
      operationId: 'listTasks',
      summary: 'Your tasks, newest first.',
      query: TaskListQuery,
      responses: [ok(TaskList), V],
      handler: async (c) => {
        c.res.json(await s().tasks.list(creatorUserId(c), c.query));
      },
    }),
    today({
      method: 'post',
      path: `${ME}/tasks`,
      operationId: 'createTask',
      summary: 'Add a task of your own.',
      body: TaskCreateRequest,
      responses: [created(TaskDto), V],
      handler: async (c) => {
        c.res.status(201).json(await s().tasks.create(creatorUserId(c), c.body));
      },
    }),
    today({
      method: 'patch',
      path: `${ME}/tasks/{id}`,
      operationId: 'updateTask',
      summary: 'Change a task you added. Automatic tasks follow their source (422).',
      body: TaskUpdateRequest,
      responses: [ok(TaskDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await s().tasks.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    today({
      method: 'delete',
      path: `${ME}/tasks/{id}`,
      operationId: 'deleteTask',
      summary: 'Delete a task you added. Automatic tasks are dismissed instead (422).',
      responses: [noContent, NF, IT],
      handler: async (c) => {
        await s().tasks.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    ...taskVerbs.map(([verb, operationId, summary]) =>
      today({
        method: 'post',
        path: `${ME}/tasks/{id}/${verb}`,
        operationId,
        summary,
        responses: [ok(TaskDto), NF, IT],
        handler: async (c) => {
          c.res.json(await s().tasks[verb](creatorUserId(c), uuidParam(c)));
        },
      })
    ),
    today({
      method: 'post',
      path: `${ME}/tasks/{id}/snooze`,
      operationId: 'snoozeTask',
      summary: 'Hide a task until a later date.',
      body: TaskSnoozeRequest,
      responses: [ok(TaskDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await s().tasks.snooze(creatorUserId(c), uuidParam(c), c.body.until));
      },
    }),
    today({
      method: 'get',
      path: `${ME}/setup-checklist`,
      operationId: 'getSetupChecklist',
      summary: 'The founding setup checklist, from real data.',
      responses: [ok(SetupChecklist)],
      handler: async (c) => {
        c.res.json(await s().tasks.setupChecklist(creatorUserId(c)));
      },
    }),
    today({
      method: 'post',
      path: `${ME}/setup-checklist/shared`,
      operationId: 'markProfileShared',
      summary: 'Record that you copied or shared your profile link.',
      responses: [noContent],
      handler: async (c) => {
        await s().tasks.markShared(creatorUserId(c));
        c.res.status(204).end();
      },
    }),
    today({
      method: 'post',
      path: `${ME}/setup-checklist/hide`,
      operationId: 'hideSetupChecklist',
      summary: 'Hide the setup checklist from Today.',
      responses: [noContent],
      handler: async (c) => {
        await s().tasks.hideChecklist(creatorUserId(c));
        c.res.status(204).end();
      },
    }),
    today({
      method: 'post',
      path: `${ME}/setup-call`,
      operationId: 'requestSetupCall',
      summary: 'Ask for the free setup call. Asking again while one is open returns it (200).',
      body: SetupCallCreateRequest,
      responses: [created(SetupCallResponse), ok(SetupCallResponse, 'Already requested'), V],
      handler: async (c) => {
        const r = await s().tasks.requestSetupCall(creatorUserId(c), c.body);
        c.res.status(r.created ? 201 : 200).json(r.body);
      },
    }),

    // ---- Deals ----
    deals({
      method: 'get',
      path: `${ME}/deals`,
      operationId: 'listDeals',
      summary: 'Your deals, most recently changed first.',
      query: DealListQuery,
      responses: [ok(DealList), V],
      handler: async (c) => {
        c.res.json(await s().deals.list(creatorUserId(c), c.query));
      },
    }),
    deals({
      method: 'get',
      path: `${ME}/deals/pipeline`,
      operationId: 'getDealPipeline',
      summary: 'Count and value per stage.',
      responses: [ok(DealPipeline)],
      handler: async (c) => {
        c.res.json(await s().deals.pipeline(creatorUserId(c)));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals`,
      operationId: 'createDeal',
      summary: 'Add a deal; the brand is found or created by name.',
      body: DealCreateRequest,
      responses: [created(DealDto), V, NF],
      handler: async (c) => {
        c.res.status(201).json(await s().deals.create(creatorUserId(c), c.body));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/quick`,
      operationId: 'logEnquiry',
      summary: '"Log an enquiry": brand + deal at Talking + "Enquiry received".',
      body: DealQuickRequest,
      responses: [created(DealDto), V],
      handler: async (c) => {
        c.res.status(201).json(await s().deals.quick(creatorUserId(c), c.body));
      },
    }),
    deals({
      method: 'get',
      path: `${ME}/deals/{id}`,
      operationId: 'getDeal',
      summary: 'A deal with its activity log.',
      responses: [ok(DealDetail), NF],
      handler: async (c) => {
        c.res.json(await s().deals.detail(creatorUserId(c), uuidParam(c)));
      },
    }),
    deals({
      method: 'patch',
      path: `${ME}/deals/{id}`,
      operationId: 'updateDeal',
      summary: 'Change a deal’s details (not its stage).',
      body: DealUpdateRequest,
      responses: [ok(DealDto), V, NF, VC, CLOSED],
      handler: async (c) => {
        c.res.json(await s().deals.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    deals({
      method: 'delete',
      path: `${ME}/deals/{id}`,
      operationId: 'deleteDeal',
      summary: 'Delete a deal. A collaboration made from it stays.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().deals.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/stage`,
      operationId: 'moveDealStage',
      summary: 'Move an open deal to another open stage. Writes a stage-change activity.',
      body: DealStageRequest,
      responses: [ok(DealDto), V, NF, VC, CLOSED, IT],
      handler: async (c) => {
        c.res.json(await s().deals.stage(creatorUserId(c), uuidParam(c), c.body.version, c.body.stage));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/win`,
      operationId: 'winDeal',
      summary: '"Confirm the deal": closes it as won and creates the collaboration, in one transaction.',
      body: DealWinRequest,
      idempotencyKey: 'required',
      responses: [created(DealWinResponse), V, NF, VC, CLOSED, IT, REUSED],
      handler: async (c) => {
        const r = await s().deals.win(creatorUserId(c), uuidParam(c), c.body, c.idempotencyKey as string);
        c.res.status(r.status).json(r.body);
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/lose`,
      operationId: 'loseDeal',
      summary: 'Close an open deal as lost, with a reason.',
      body: DealLoseRequest,
      responses: [ok(DealDto), V, NF, VC, CLOSED],
      handler: async (c) => {
        c.res.json(await s().deals.lose(creatorUserId(c), uuidParam(c), c.body.version, c.body.reason));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/reopen`,
      operationId: 'reopenDeal',
      summary: 'Reopen a lost deal at an open stage. Won deals stay won.',
      body: DealReopenRequest,
      responses: [ok(DealDto), V, NF, VC, CLOSED, IT],
      handler: async (c) => {
        c.res.json(await s().deals.reopen(creatorUserId(c), uuidParam(c), c.body.version, c.body.stage));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/follow-up-done`,
      operationId: 'dealFollowUpDone',
      summary: '"Done, remind me in N days".',
      body: DealFollowUpDoneRequest,
      responses: [ok(DealDto), V, NF, VC, CLOSED],
      handler: async (c) => {
        c.res.json(await s().deals.followUpDone(creatorUserId(c), uuidParam(c), c.body.version, c.body.days));
      },
    }),
    deals({
      method: 'get',
      path: `${ME}/deals/{id}/activities`,
      operationId: 'listDealActivities',
      summary: 'A deal’s activity log, newest first.',
      responses: [ok(DealActivityList), NF],
      handler: async (c) => {
        c.res.json(await s().deals.activities(creatorUserId(c), uuidParam(c)));
      },
    }),
    deals({
      method: 'post',
      path: `${ME}/deals/{id}/activities`,
      operationId: 'logDealActivity',
      summary: '"Log a conversation". On an open deal it may move the stage and sets the next follow-up.',
      body: DealActivityCreateRequest,
      responses: [created(DealDto), V, NF],
      handler: async (c) => {
        c.res.status(201).json(await s().deals.addActivity(creatorUserId(c), uuidParam(c), c.body));
      },
    }),

    // ---- Routed enquiry inbox ----
    inbox({
      method: 'get',
      path: `${ME}/brand-enquiries`,
      operationId: 'listInbox',
      summary: 'Brand enquiries the Grovyn team sent you. Contact details appear only after you accept.',
      query: InboxQuery,
      responses: [ok(InboxEnquiryList), V],
      handler: async (c) => {
        c.res.json(await s().deals.inbox.list(creatorUserId(c), c.query.status));
      },
    }),
    inbox({
      method: 'post',
      path: `${ME}/brand-enquiries/{id}/accept`,
      operationId: 'acceptEnquiry',
      summary: 'Accept: shows the contact and creates the brand and a deal at Talking.',
      idempotencyKey: 'required',
      responses: [ok(InboxAcceptResponse), NF, IT, REUSED],
      handler: async (c) => {
        const r = await s().deals.inbox.accept(
          creatorUserId(c),
          uuidParam(c),
          c.idempotencyKey as string,
          requestMeta(c)
        );
        c.res.status(r.status).json(r.body);
      },
    }),
    inbox({
      method: 'post',
      path: `${ME}/brand-enquiries/{id}/decline`,
      operationId: 'declineEnquiry',
      summary: 'Decline, with a reason the Grovyn team sees.',
      body: InboxDeclineRequest,
      responses: [ok(InboxEnquiryDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await s().deals.inbox.decline(creatorUserId(c), uuidParam(c), c.body.reason, requestMeta(c)));
      },
    }),
    inbox({
      method: 'post',
      path: `${ME}/brand-enquiries/{id}/report`,
      operationId: 'reportEnquiry',
      summary: 'Report an enquiry to the Grovyn team.',
      body: InboxReportRequest,
      responses: [ok(InboxEnquiryDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await s().deals.inbox.report(creatorUserId(c), uuidParam(c), c.body, requestMeta(c)));
      },
    }),

    // ---- Brands ----
    brands({
      method: 'get',
      path: `${ME}/brands`,
      operationId: 'listBrands',
      summary: 'Your brands (private CRM), most recently changed first.',
      query: BrandListQuery,
      responses: [ok(BrandList), V],
      handler: async (c) => {
        c.res.json(await s().brands.list(creatorUserId(c), c.query));
      },
    }),
    brands({
      method: 'post',
      path: `${ME}/brands`,
      operationId: 'createBrand',
      summary: 'Add a brand. A name you already have is 409 BRAND_EXISTS with its id.',
      body: BrandCreateRequest,
      responses: [created(BrandDto), V, err(409, 'BRAND_EXISTS (details.brandId)')],
      handler: async (c) => {
        c.res.status(201).json(await s().brands.create(creatorUserId(c), c.body));
      },
    }),
    brands({
      method: 'get',
      path: `${ME}/brands/{id}`,
      operationId: 'getBrand',
      summary: 'A brand with contacts, deals, collaborations and history.',
      responses: [ok(BrandDetail), NF],
      handler: async (c) => {
        c.res.json(await s().brands.detail(creatorUserId(c), uuidParam(c)));
      },
    }),
    brands({
      method: 'get',
      path: `${ME}/brands/{id}/summary`,
      operationId: 'getBrandSummary',
      summary: 'Counts and agreed fees with a brand.',
      responses: [ok(BrandSummary), NF],
      handler: async (c) => {
        c.res.json(await s().brands.summary(creatorUserId(c), uuidParam(c)));
      },
    }),
    brands({
      method: 'patch',
      path: `${ME}/brands/{id}`,
      operationId: 'updateBrand',
      summary: 'Change a brand.',
      body: BrandUpdateRequest,
      responses: [ok(BrandDto), V, NF, VC, err(409, 'BRAND_EXISTS (details.brandId)')],
      handler: async (c) => {
        c.res.json(await s().brands.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    brands({
      method: 'delete',
      path: `${ME}/brands/{id}`,
      operationId: 'deleteBrand',
      summary: 'Delete a brand that has no deals or collaborations.',
      responses: [noContent, NF, err(422, 'BRAND_IN_USE')],
      handler: async (c) => {
        await s().brands.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    brands({
      method: 'get',
      path: `${ME}/brands/{id}/contacts`,
      operationId: 'listBrandContacts',
      summary: 'A brand’s contacts, primary first.',
      responses: [ok(BrandContactList), NF],
      handler: async (c) => {
        c.res.json(await s().brands.contacts.list(creatorUserId(c), uuidParam(c)));
      },
    }),
    brands({
      method: 'post',
      path: `${ME}/brands/{id}/contacts`,
      operationId: 'createBrandContact',
      summary: 'Add a contact at a brand.',
      body: BrandContactCreateRequest,
      responses: [created(BrandContactDto), V, NF],
      handler: async (c) => {
        c.res.status(201).json(await s().brands.contacts.create(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    brands({
      method: 'patch',
      path: `${ME}/brand-contacts/{id}`,
      operationId: 'updateBrandContact',
      summary: 'Change a brand contact.',
      body: BrandContactUpdateRequest,
      responses: [ok(BrandContactDto), V, NF],
      handler: async (c) => {
        c.res.json(await s().brands.contacts.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    brands({
      method: 'delete',
      path: `${ME}/brand-contacts/{id}`,
      operationId: 'deleteBrandContact',
      summary: 'Remove a brand contact.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().brands.contacts.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- Collaborations ----
    collabs({
      method: 'get',
      path: `${ME}/collaborations`,
      operationId: 'listCollaborations',
      summary: 'Your collaborations, most recently changed first.',
      query: CollaborationListQuery,
      responses: [ok(CollaborationList), V],
      handler: async (c) => {
        c.res.json(await s().collaborations.list(creatorUserId(c), c.query));
      },
    }),
    collabs({
      method: 'get',
      path: `${ME}/collaborations/{id}`,
      operationId: 'getCollaboration',
      summary: 'A collaboration with deliverables, rights, exclusivity, barter and figures.',
      responses: [ok(CollaborationDetail), NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.get(creatorUserId(c), uuidParam(c)));
      },
    }),
    collabs({
      method: 'patch',
      path: `${ME}/collaborations/{id}`,
      operationId: 'updateCollaboration',
      summary: 'Change a collaboration’s details.',
      body: CollaborationUpdateRequest,
      responses: [ok(CollaborationDetail), V, NF, VC],
      handler: async (c) => {
        c.res.json(await s().collaborations.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'post',
      path: `${ME}/collaborations/{id}/status`,
      operationId: 'setCollaborationStatus',
      summary: 'Set the status. Completed and cancelled record when.',
      body: CollaborationStatusRequest,
      responses: [ok(CollaborationDetail), V, NF, VC, IT],
      handler: async (c) => {
        c.res.json(await s().collaborations.status(creatorUserId(c), uuidParam(c), c.body.version, c.body.status));
      },
    }),
    collabs({
      method: 'put',
      path: `${ME}/collaborations/{id}/terms`,
      operationId: 'putCollaborationTerms',
      summary: 'Advance and payment terms.',
      body: TermsPutRequest,
      responses: [ok(CollaborationDetail), V, NF, VC],
      handler: async (c) => {
        c.res.json(await s().collaborations.terms(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'put',
      path: `${ME}/collaborations/{id}/usage-rights`,
      operationId: 'putUsageRights',
      summary: 'Set usage rights; the end date is start + months, in calendar months.',
      body: UsageRightsPutRequest,
      responses: [ok(CollaborationDetail), V, NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.putUsageRights(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'put',
      path: `${ME}/collaborations/{id}/exclusivity`,
      operationId: 'putExclusivity',
      summary: 'Set the exclusivity.',
      body: ExclusivityPutRequest,
      responses: [ok(CollaborationDetail), V, NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.putExclusivity(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'delete',
      path: `${ME}/collaborations/{id}/exclusivity`,
      operationId: 'deleteExclusivity',
      summary: 'Remove the exclusivity.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().collaborations.deleteExclusivity(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    collabs({
      method: 'put',
      path: `${ME}/collaborations/{id}/barter`,
      operationId: 'putBarter',
      summary: 'Record what you receive in kind. Barter can count as income for tax; check with your CA.',
      body: BarterPutRequest,
      responses: [ok(CollaborationDetail), V, NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.putBarter(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'delete',
      path: `${ME}/collaborations/{id}/barter`,
      operationId: 'deleteBarter',
      summary: 'Remove the barter record.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().collaborations.deleteBarter(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    collabs({
      method: 'get',
      path: `${ME}/collaborations/{id}/deliverables`,
      operationId: 'listDeliverables',
      summary: 'A collaboration’s deliverables.',
      responses: [ok(DeliverableList), NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.deliverables.list(creatorUserId(c), uuidParam(c)));
      },
    }),
    collabs({
      method: 'post',
      path: `${ME}/collaborations/{id}/deliverables`,
      operationId: 'createDeliverable',
      summary: 'Add a deliverable.',
      body: DeliverableCreateRequest,
      responses: [created(DeliverableDto), V, NF],
      handler: async (c) => {
        c.res.status(201).json(await s().collaborations.deliverables.create(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'patch',
      path: `${ME}/deliverables/{id}`,
      operationId: 'updateDeliverable',
      summary: 'Change a deliverable.',
      body: DeliverableUpdateRequest,
      responses: [ok(DeliverableDto), V, NF, err(422, 'LIVE_URL_REQUIRED')],
      handler: async (c) => {
        c.res.json(await s().collaborations.deliverables.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'delete',
      path: `${ME}/deliverables/{id}`,
      operationId: 'deleteDeliverable',
      summary: 'Remove a deliverable.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().collaborations.deliverables.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    collabs({
      method: 'post',
      path: `${ME}/deliverables/{id}/status`,
      operationId: 'setDeliverableStatus',
      summary: 'Set a deliverable’s status. Published needs the live link.',
      body: DeliverableStatusRequest,
      responses: [ok(DeliverableStatusResponse), V, NF, err(422, 'LIVE_URL_REQUIRED')],
      handler: async (c) => {
        c.res.json(
          await s().collaborations.deliverables.status(creatorUserId(c), uuidParam(c), c.body.status, c.body.liveUrl)
        );
      },
    }),
    collabs({
      method: 'post',
      path: `${ME}/deliverables/{id}/revisions`,
      operationId: 'requestDeliverableChanges',
      summary: 'Record a change request. More than agreed is flagged, never blocked.',
      body: DeliverableRevisionRequest,
      responses: [created(DeliverableDto), V, NF, IT],
      handler: async (c) => {
        c.res
          .status(201)
          .json(await s().collaborations.deliverables.addRevision(creatorUserId(c), uuidParam(c), c.body.note));
      },
    }),
    collabs({
      method: 'get',
      path: `${ME}/collaborations/{id}/metrics`,
      operationId: 'listCampaignMetrics',
      summary: 'Campaign figures you noted (self-reported).',
      responses: [ok(CampaignMetricList), NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.metrics.list(creatorUserId(c), uuidParam(c)));
      },
    }),
    collabs({
      method: 'post',
      path: `${ME}/collaborations/{id}/metrics`,
      operationId: 'createCampaignMetric',
      summary: 'Note a campaign figure (self-reported, with the date).',
      body: CampaignMetricCreateRequest,
      responses: [created(CampaignMetricDto), V, NF],
      handler: async (c) => {
        c.res.status(201).json(await s().collaborations.metrics.create(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'patch',
      path: `${ME}/campaign-metrics/{id}`,
      operationId: 'updateCampaignMetric',
      summary: 'Change a campaign figure.',
      body: CampaignMetricUpdateRequest,
      responses: [ok(CampaignMetricDto), V, NF],
      handler: async (c) => {
        c.res.json(await s().collaborations.metrics.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    collabs({
      method: 'delete',
      path: `${ME}/campaign-metrics/{id}`,
      operationId: 'deleteCampaignMetric',
      summary: 'Remove a campaign figure.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().collaborations.metrics.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- Planner ----
    planner({
      method: 'get',
      path: `${ME}/content-plan`,
      operationId: 'listPlanItems',
      summary: 'Your content plan, by planned date.',
      query: PlanQuery,
      responses: [ok(PlanItemList), V],
      handler: async (c) => {
        c.res.json(await s().planner.list(creatorUserId(c), c.query));
      },
    }),
    planner({
      method: 'get',
      path: `${ME}/content-plan/calendar`,
      operationId: 'getPlanCalendar',
      summary: 'Planned content and deliverable dates between two days (at most 92 days).',
      query: PlanCalendarQuery,
      responses: [ok(PlanCalendar), V],
      handler: async (c) => {
        c.res.json(await s().planner.calendar(creatorUserId(c), c.query.from, c.query.to));
      },
    }),
    planner({
      method: 'post',
      path: `${ME}/content-plan`,
      operationId: 'createPlanItem',
      summary: 'Add a content idea or plan.',
      body: PlanItemCreateRequest,
      responses: [created(PlanItemDto), V],
      handler: async (c) => {
        c.res.status(201).json(await s().planner.create(creatorUserId(c), c.body));
      },
    }),
    planner({
      method: 'patch',
      path: `${ME}/content-plan/{id}`,
      operationId: 'updatePlanItem',
      summary: 'Change a plan item.',
      body: PlanItemUpdateRequest,
      responses: [ok(PlanItemDto), V, NF, VC],
      handler: async (c) => {
        c.res.json(await s().planner.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    planner({
      method: 'delete',
      path: `${ME}/content-plan/{id}`,
      operationId: 'deletePlanItem',
      summary: 'Remove a plan item.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().planner.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    planner({
      method: 'post',
      path: `${ME}/content-plan/{id}/to-portfolio`,
      operationId: 'planItemToPortfolio',
      summary: '"Add to portfolio": makes a portfolio item from a published post.',
      body: PlanToPortfolioRequest,
      responses: [created(PlanToPortfolioResponse), V, NF, IT],
      handler: async (c) => {
        c.res.status(201).json(await s().planner.toPortfolio(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
  ];
}
