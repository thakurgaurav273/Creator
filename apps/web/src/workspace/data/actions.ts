// Commands the workspace sends to its data source. Each maps to one API endpoint in FRONTEND_CONTRACT §7.2;
// P8a implements them with the generated API client. During P0.5 only the dev demo adapter implements them.
import type {
  AccountState,
  CollabStatus,
  DeliverableStatus,
  Id,
  NotificationType,
  VisibilityLabel,
  WorkspaceData,
} from '@grovyn/contracts';

export type WorkspaceAction =
  | { type: 'gate.resubmit'; name: string; city: string; link: string; note: string }
  | { type: 'task.create'; t: string; due: string }
  | { type: 'task.complete'; id: Id }
  | { type: 'deal.quick'; brand: string; src: string; value: string; what: string; msg: string }
  | { type: 'deal.create'; brand: string; stage: string; next: string; title: string; value: string }
  | { type: 'deal.createLead'; brand: string }
  | {
      type: 'deal.update';
      id: Id;
      stage?: string;
      next?: string;
      title: string;
      value: string;
      services: string;
      notes: string;
    }
  | { type: 'deal.logActivity'; id: Id; activity: string; t: string; next: string }
  | { type: 'deal.followUpDone'; id: Id }
  | { type: 'deal.addLink'; id: Id; n: string; u: string }
  | {
      type: 'deal.win';
      id: Id;
      value: string;
      title: string;
      dels: string;
      due: string;
      pub: string;
      adv: string;
      days: string;
      scope: string;
      months: string;
      bitem: string;
      bval: string;
      advinv: boolean;
    }
  | { type: 'deal.lose'; id: Id; reason: string }
  | { type: 'deal.reopen'; id: Id }
  | { type: 'enquiry.accept'; id: Id }
  | { type: 'enquiry.decline'; id: Id; reason: string }
  | {
      type: 'report.create';
      target: 'enquiry' | 'brand' | 'person';
      id: Id;
      reason: string;
      details: string;
      block: boolean;
    }
  | { type: 'brand.create'; n: string; i: string; c: string; s: string }
  | { type: 'brand.update'; id: Id; rel: string; source: string; industry: string; city: string; notes: string }
  | { type: 'brand.addContact'; id: Id; n: string; ch: string; v: string }
  | { type: 'collab.setStatus'; id: Id; status: CollabStatus }
  | { type: 'collab.updateOverview'; id: Id; brief: string; cst: string; clink: string }
  | { type: 'collab.addReference'; id: Id; n: string; u: string }
  | {
      type: 'collab.updateTerms';
      id: Id;
      scope: string;
      start: string;
      months: string;
      excl: string;
      exclUntil: string;
      adv: string;
      days: string;
    }
  | { type: 'collab.saveBarter'; id: Id; item: string; value: string; rec: boolean }
  | { type: 'collab.toggleBarterReceived'; id: Id }
  | { type: 'collab.clearBarter'; id: Id }
  | { type: 'collab.invoiceAdvance'; id: Id }
  | { type: 'deliverable.add'; collab: Id; t: string; qty: string; due: string; pub: string; pl: string; rmax: string }
  | { type: 'deliverable.setStatus'; collab: Id; id: Id; st: DeliverableStatus }
  | { type: 'deliverable.setLink'; collab: Id; id: Id; link: string }
  | { type: 'deliverable.logRevision'; collab: Id; id: Id; t: string }
  | {
      type: 'plan.save';
      id: Id | null;
      t: string;
      st: string;
      pl: string;
      date: string;
      c: string;
      cap: string;
      ref: string;
    }
  | { type: 'plan.quickIdea'; t: string }
  | { type: 'plan.delete'; id: Id }
  | { type: 'plan.toPortfolio'; id: Id }
  | { type: 'interest.toggle'; key: 'opps' | 'automations' }
  | { type: 'interest.survey'; options: string[]; more: string }
  | {
      type: 'invoice.create';
      b: string;
      client: string;
      c: string;
      desc: string;
      amt: string;
      due: string;
      gst: string;
      tds: string;
    }
  | { type: 'payment.record'; invoice: Id; a: string; at: string; mode: string }
  | { type: 'reminder.logCopy'; invoice: Id }
  | { type: 'expense.create'; t: string; a: string; c: string }
  | { type: 'connection.request'; to: Id; note: string }
  | { type: 'connection.accept'; id: Id }
  | { type: 'connection.decline'; id: Id }
  | { type: 'connection.withdraw'; id: Id }
  | { type: 'connection.remove'; person: Id }
  | { type: 'saved.toggle'; person: Id }
  | { type: 'block.add'; person: Id }
  | { type: 'block.remove'; person: Id }
  | { type: 'collabRequest.send'; to: Id; kind: string; idea: string; when: string; budget: string }
  | { type: 'collabRequest.accept'; id: Id; track: boolean }
  | { type: 'collabRequest.decline'; id: Id }
  | { type: 'collabRequest.withdraw'; id: Id }
  | { type: 'collabRequest.track'; id: Id }
  | {
      type: 'profile.update';
      patch: Partial<
        Pick<
          WorkspaceData['me'],
          'display' | 'headline' | 'about' | 'availability' | 'openTo' | 'formats' | 'showRates' | 'madeWith'
        >
      >;
    }
  | { type: 'link.add'; t: string; u: string }
  | { type: 'link.toggle'; id: Id; on: boolean }
  | { type: 'link.move'; id: Id; by: -1 | 1 }
  | { type: 'link.delete'; id: Id }
  | { type: 'service.add'; n: string; from: string; d: string }
  | { type: 'service.delete'; id: Id }
  | { type: 'audience.save'; rows: string; src: string; at: string }
  | { type: 'visibility.set'; key: VisibilityLabel; value: boolean }
  | { type: 'work.add'; kind: string; url: string; title: string; views: string; rec: string; feat: boolean }
  | { type: 'work.toggleFeatured'; id: Id }
  | { type: 'work.toggleCaseStudy'; id: Id }
  | { type: 'work.move'; id: Id; by: -1 | 1 }
  | { type: 'work.delete'; id: Id }
  | { type: 'notification.read'; id: Id }
  | { type: 'notification.readAll' }
  | {
      type: 'settings.invoicing';
      prefix: string;
      payDays: string;
      upi: string;
      holder: string;
      bank: string;
      acct: string;
      ifsc: string;
      pan: string;
      gstin: string;
      gstReg: boolean;
    }
  | { type: 'settings.followDays'; value: string }
  | { type: 'settings.account'; name: string; phone: string; slug: string }
  | { type: 'notificationPref.set'; key: NotificationType; channel: 0 | 1; value: boolean }
  | { type: 'setup.shared' }
  | { type: 'setup.hide' }
  | { type: 'setupCall.request'; mode: string; time: string; phone: string; note: string }
  | { type: 'feedback.send'; k: string; m: string; ok: boolean; page: string }
  | { type: 'privacy.request'; kind: 'correct' | 'delete' }
  | { type: 'profile.publish'; consent: boolean };

/** Values some commands return to the UI (for the success toast shown after the write resolves). */
export interface ActionResult {
  invoiceNo?: string;
  collabId?: Id;
  brandName?: string;
  balance?: number;
  saved?: boolean;
  fullyPaid?: boolean;
  completed?: boolean;
  allPublished?: boolean;
  publishedNow?: boolean;
  personName?: string;
  /** setup checklist became complete with this write (celebration). */
  setupCompleted?: boolean;
}

export interface WorkspaceSource {
  /** true only for the dev demo adapter */
  readonly demo: boolean;
  load(): Promise<WorkspaceData>;
  act(action: WorkspaceAction): Promise<ActionResult>;
  exportCsv(): Promise<string>;
  /** dev demo only: switch between the sample and day-one data, and the gate state */
  demoControls?: {
    setMode(mode: 'sample' | 'fresh'): void;
    setAccount(acct: AccountState): void;
  };
}
