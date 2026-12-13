// DEV-ONLY in-memory implementation of WorkspaceSource. It reproduces the legacy prototype's state changes
// (legacy/workspace.html event handlers, L1569–1921) so the React screens can be compared with the original.
// It is not a backend: nothing persists, nothing is sent. Removed in P8 (BUILD_SPEC §0B).
import {
  addDays,
  createWorkspaceModel,
  HTTPS_URL,
  invoiceBalance,
  invoiceTotal,
  legacyInvoiceNumber,
  parseDateInput,
  parseDeliverableLine,
  TILE_COLOURS,
  type AccountState,
  type Brand,
  type Collab,
  type ContentPlatform,
  type Deliverable,
  type Id,
  type Invoice,
  type PaymentMode,
  type PlanStage,
  type Source,
  type Stage,
  type WorkKind,
  type WorkspaceData,
} from '@grovyn/contracts';
import type { ActionResult, WorkspaceAction, WorkspaceSource } from '../workspace/data/actions';
import { makeFresh, makeSample } from './workspaceSample';

export function createDemoWorkspaceSource(now: Date): WorkspaceSource {
  let S: WorkspaceData = makeSample(now);
  let idSeq = 1000;
  const nid = () => ++idSeq;
  const ahead = (n: number) => addDays(now, n);
  const m = () => createWorkspaceModel(S, now);
  const brand = (id: Id | null) => S.brands.find((b) => b.id === id);
  const deal = (id: Id) => {
    const d = S.deals.find((x) => x.id === id);
    if (!d) throw new Error('Deal not found');
    return d;
  };
  const collab = (id: Id) => {
    const c = S.collabs.find((x) => x.id === id);
    if (!c) throw new Error('Collaboration not found');
    return c;
  };
  const del = (c: Collab, id: Id): Deliverable => {
    const x = c.dels.find((d) => d.id === id);
    if (!x) throw new Error('Deliverable not found');
    return x;
  };
  function findOrCreateBrand(name: string, source: string): Brand {
    const n = name.trim();
    let b = S.brands.find((x) => x.name.toLowerCase() === n.toLowerCase());
    if (!b) {
      b = {
        id: nid(),
        name: n,
        industry: '',
        city: '',
        source: (source || 'My pitch') as Source,
        rel: 'New',
        notes: '',
        contacts: [],
      };
      S.brands.push(b);
    }
    return b;
  }
  function createInvoice(o: {
    b: Id | null;
    c: Id | null;
    client?: string;
    desc: string;
    amt: number;
    gst?: number;
    tds?: number;
    due?: Date | null;
    days?: number;
  }): Invoice {
    const no = legacyInvoiceNumber(S.set.prefix, S.invSeq++);
    const i: Invoice = {
      id: nid(),
      no,
      c: o.c || null,
      b: o.b || null,
      client: o.client || '',
      desc: o.desc,
      amt: o.amt,
      gst: o.gst || 0,
      tds: o.tds || 0,
      issued: new Date(),
      due: o.due || ahead(o.days || S.set.payDays),
      pays: [],
      rem: [],
    };
    S.invoices.push(i);
    return i;
  }
  /** legacy checkSetupDone: returns true the first time every setup item is done */
  function checkSetupDone(): boolean {
    if (
      m()
        .setupItems()
        .every((x) => x[1]) &&
      !S.setup.celebrated
    ) {
      S.setup.celebrated = true;
      return true;
    }
    return false;
  }
  function blockPerson(id: Id) {
    const c = S.conn;
    c.blocked.push(id);
    c.connected = c.connected.filter((x) => x !== id);
    c.saved = c.saved.filter((x) => x !== id);
    c.incoming = c.incoming.filter((r) => r.from !== id);
    c.outgoing = c.outgoing.filter((r) => r.to !== id);
    S.creq
      .filter((r) => r.who === id && r.status === 'Pending')
      .forEach((r) => {
        r.status = 'Cancelled';
      });
  }
  function trackCreq(id: Id): Collab {
    const r = S.creq.find((x) => x.id === id);
    if (!r) throw new Error('Request not found');
    const p = S.people.find((x) => x.id === r.who);
    if (!p) throw new Error('Creator not found');
    const c: Collab = {
      id: nid(),
      b: null,
      p: p.id,
      deal: null,
      title: r.type + ' with ' + p.name,
      value: 0,
      status: 'Not started',
      brief: r.idea,
      refs: [],
      dels: [
        {
          id: nid(),
          t: r.type,
          qty: 1,
          pl: 'Instagram',
          due: ahead(14),
          pub: null,
          st: 'To do',
          rev: 0,
          rmax: 0,
          link: '',
          notes: [],
        },
      ],
      contract: { st: 'Not discussed', link: '' },
      usage: { scope: 'Shared between both creators', start: ahead(14), months: 0, excl: 'None', exclUntil: null },
      terms: { adv: 0, days: 0 },
      report: [],
      barter: null,
    };
    S.collabs.push(c);
    r.collab = c.id;
    return c;
  }
  const move = <T extends { id: Id }>(list: T[], id: Id, by: number) => {
    const i = list.findIndex((x) => x.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    const tmp = list[i]!;
    list[i] = list[j]!;
    list[j] = tmp;
  };

  function apply(a: WorkspaceAction): ActionResult {
    switch (a.type) {
      case 'gate.resubmit':
        S.me.display = a.name.trim();
        S.me.city = a.city.trim();
        S.acct = 'pending';
        return {};
      case 'task.create':
        S.tasks.push({ id: nid(), t: a.t.trim(), due: parseDateInput(a.due), done: false });
        return {};
      case 'task.complete': {
        const t = S.tasks.find((x) => x.id === a.id);
        if (t) t.done = true;
        return {};
      }
      case 'deal.quick': {
        const b = findOrCreateBrand(a.brand, a.src);
        const d = {
          id: nid(),
          b: b.id,
          title: a.what.trim() || 'New enquiry',
          stage: 'Talking' as Stage,
          value: Number(a.value) || 0,
          services: a.what,
          created: new Date(),
          last: new Date(),
          next: new Date(),
          notes: '',
          links: [],
        };
        S.deals.push(d);
        S.logs.push({ b: b.id, d: d.id, type: 'Enquiry received', t: a.msg.trim() || 'Via ' + a.src, at: new Date() });
        return { brandName: b.name, setupCompleted: checkSetupDone() };
      }
      case 'deal.create': {
        const br = findOrCreateBrand(a.brand, 'My pitch');
        S.deals.push({
          id: nid(),
          b: br.id,
          title: a.title.trim() || 'New deal',
          stage: a.stage as Stage,
          value: Number(a.value) || 0,
          services: '',
          created: new Date(),
          last: a.stage === 'Lead' ? null : new Date(),
          next: parseDateInput(a.next),
          notes: '',
          links: [],
        });
        return { setupCompleted: checkSetupDone() };
      }
      case 'deal.createLead': {
        const b = findOrCreateBrand(a.brand, 'My pitch');
        S.deals.push({
          id: nid(),
          b: b.id,
          title: 'Pitch',
          stage: 'Lead',
          value: 0,
          services: '',
          created: new Date(),
          last: null,
          next: ahead(S.set.followDays),
          notes: '',
          links: [],
        });
        return { setupCompleted: checkSetupDone() };
      }
      case 'deal.update': {
        const d = deal(a.id);
        if (a.stage) d.stage = a.stage as Stage;
        if (a.next !== undefined) d.next = parseDateInput(a.next);
        d.title = a.title || d.title;
        d.value = Number(a.value) || 0;
        d.services = a.services;
        d.notes = a.notes;
        return {};
      }
      case 'deal.logActivity': {
        const d = deal(a.id);
        S.logs.push({ b: d.b, d: d.id, type: a.activity as 'Message', t: a.t.trim(), at: new Date() });
        d.last = new Date();
        d.next = parseDateInput(a.next);
        if (d.stage === 'Lead') d.stage = 'Pitched';
        if (a.activity === 'They replied' && d.stage === 'Pitched') d.stage = 'Talking';
        return {};
      }
      case 'deal.followUpDone': {
        const d = deal(a.id);
        d.last = new Date();
        d.next = ahead(S.set.followDays);
        if (d.stage === 'Lead') d.stage = 'Pitched';
        S.logs.push({ b: d.b, d: d.id, type: 'Follow-up', t: 'Followed up', at: new Date() });
        return {};
      }
      case 'deal.addLink':
        deal(a.id).links.push({ n: a.n.trim(), u: a.u.trim() });
        return {};
      case 'deal.win': {
        const d = deal(a.id);
        const value = Number(a.value) || 0;
        const bitem = a.bitem.trim();
        const due = parseDateInput(a.due);
        const pub = parseDateInput(a.pub);
        const dels: Deliverable[] = a.dels
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => {
            const x = parseDeliverableLine(s);
            return {
              id: nid(),
              t: x.title,
              qty: x.qty,
              pl: 'Instagram',
              due,
              pub,
              st: 'To do',
              rev: 0,
              rmax: 1,
              link: '',
              notes: [],
            };
          });
        const adv = Number(a.adv);
        const c: Collab = {
          id: nid(),
          b: d.b,
          p: null,
          deal: d.id,
          title: a.title || d.title,
          value,
          status: 'Not started',
          brief: '',
          refs: [],
          dels: dels.length
            ? dels
            : [
                {
                  id: nid(),
                  t: 'First deliverable',
                  qty: 1,
                  pl: 'Instagram',
                  due,
                  pub,
                  st: 'To do',
                  rev: 0,
                  rmax: 1,
                  link: '',
                  notes: [],
                },
              ],
          contract: { st: 'Not discussed', link: '' },
          usage: {
            scope: a.scope,
            start: pub || due || new Date(),
            months: Number(a.months) || 0,
            excl: 'None',
            exclUntil: null,
          },
          terms: { adv, days: Number(a.days) || S.set.payDays },
          report: [],
          barter: bitem ? { item: bitem, value: Number(a.bval) || 0, received: false, at: null } : null,
        };
        S.collabs.push(c);
        Object.assign(d, { stage: 'Won', value, collab: c.id, next: null });
        const b = brand(d.b);
        if (b) b.rel = 'Active';
        S.logs.push({
          b: d.b,
          d: d.id,
          type: 'Won',
          t: 'Confirmed at ₹' + Math.round(value).toLocaleString('en-IN') + (bitem ? ' plus ' + bitem : ''),
          at: new Date(),
        });
        if (a.advinv && adv > 0 && value > 0)
          createInvoice({
            b: d.b,
            c: c.id,
            desc: c.title + ': ' + adv + '% advance',
            amt: Math.round((value * adv) / 100),
            days: c.terms.days,
          });
        return { collabId: c.id };
      }
      case 'deal.lose': {
        const d = deal(a.id);
        Object.assign(d, { stage: 'Lost', lost: a.reason, next: null });
        S.logs.push({ b: d.b, d: d.id, type: 'Lost', t: a.reason, at: new Date() });
        return {};
      }
      case 'deal.reopen':
        Object.assign(deal(a.id), { stage: 'Talking', next: new Date(), lost: '' });
        return {};
      case 'enquiry.accept': {
        const r = S.inbox.find((x) => x.id === a.id);
        if (!r || r.status !== 'New') return {};
        r.status = 'Accepted';
        const b = findOrCreateBrand(r.brand, 'Grovyn enquiry');
        if (!b.industry) b.industry = r.industry;
        if (!b.city) b.city = r.city;
        if (r.contact) b.contacts.push(r.contact);
        const d = {
          id: nid(),
          b: b.id,
          title: r.ask,
          stage: 'Talking' as Stage,
          value: 0,
          services: r.ask,
          created: new Date(),
          last: new Date(),
          next: new Date(),
          notes: 'Budget: ' + r.budget + ' · When: ' + r.when,
          links: [],
        };
        S.deals.push(d);
        S.logs.push({
          b: b.id,
          d: d.id,
          type: 'Enquiry accepted',
          t: "Grovyn shared the brand's contact details with you.",
          at: new Date(),
        });
        return { brandName: r.brand };
      }
      case 'enquiry.decline': {
        const r = S.inbox.find((x) => x.id === a.id);
        if (r) r.status = 'Declined';
        return {};
      }
      case 'report.create':
        if (a.target === 'enquiry') {
          const r = S.inbox.find((x) => x.id === a.id);
          if (r) r.status = 'Reported';
        }
        if (a.target === 'person' && a.block) blockPerson(a.id);
        return {};
      case 'brand.create':
        S.brands.push({
          id: nid(),
          name: a.n.trim(),
          industry: a.i,
          city: a.c,
          source: a.s as Source,
          rel: 'New',
          notes: '',
          contacts: [],
        });
        return {};
      case 'brand.update': {
        const b = brand(a.id);
        if (b) Object.assign(b, { rel: a.rel, source: a.source, industry: a.industry, city: a.city, notes: a.notes });
        return {};
      }
      case 'brand.addContact':
        brand(a.id)?.contacts.push({ n: a.n.trim(), ch: a.ch, v: a.v.trim() });
        return {};
      case 'collab.setStatus': {
        const c = collab(a.id);
        const was = c.status;
        c.status = a.status;
        return { completed: a.status === 'Completed' && was !== 'Completed' };
      }
      case 'collab.updateOverview': {
        const c = collab(a.id);
        c.brief = a.brief;
        c.contract = { st: a.cst as Collab['contract']['st'], link: a.clink.trim() };
        return {};
      }
      case 'collab.addReference':
        collab(a.id).refs.push({ n: a.n.trim(), u: a.u.trim() });
        return {};
      case 'collab.updateTerms': {
        const c = collab(a.id);
        c.usage = {
          scope: a.scope,
          start: parseDateInput(a.start) || c.usage.start,
          months: Math.max(0, Number(a.months) || 0),
          excl: a.excl,
          exclUntil: parseDateInput(a.exclUntil),
        };
        c.terms = { adv: Math.min(100, Math.max(0, Number(a.adv) || 0)), days: Math.max(0, Number(a.days) || 0) };
        return {};
      }
      case 'collab.saveBarter': {
        const c = collab(a.id);
        c.barter = {
          item: a.item.trim(),
          value: Math.max(0, Number(a.value) || 0),
          received: a.rec,
          at: a.rec ? (c.barter && c.barter.at) || new Date() : null,
        };
        return {};
      }
      case 'collab.toggleBarterReceived': {
        const c = collab(a.id);
        if (!c.barter) return {};
        c.barter.received = !c.barter.received;
        c.barter.at = c.barter.received ? new Date() : null;
        return { saved: c.barter.received };
      }
      case 'collab.clearBarter':
        collab(a.id).barter = null;
        return {};
      case 'collab.invoiceAdvance': {
        const c = collab(a.id);
        const i = createInvoice({
          b: c.b,
          c: c.id,
          client: c.b ? '' : m().collabName(c),
          desc: c.title + ': ' + c.terms.adv + '% advance',
          amt: Math.round((c.value * c.terms.adv) / 100),
          days: c.terms.days,
        });
        return { invoiceNo: i.no };
      }
      case 'deliverable.add':
        collab(a.collab).dels.push({
          id: nid(),
          t: a.t.trim(),
          qty: Math.max(1, Number(a.qty) || 1),
          pl: a.pl as ContentPlatform,
          due: parseDateInput(a.due),
          pub: parseDateInput(a.pub),
          st: 'To do',
          rev: 0,
          rmax: Math.max(0, Number(a.rmax) || 0),
          link: '',
          notes: [],
        });
        return {};
      case 'deliverable.setStatus': {
        const c = collab(a.collab);
        del(c, a.id).st = a.st;
        if (c.status === 'Not started' && a.st !== 'To do') c.status = 'In production';
        return { allPublished: c.dels.every((d) => d.st === 'Published') && c.value > 0 };
      }
      case 'deliverable.setLink':
        del(collab(a.collab), a.id).link = a.link.trim();
        return {};
      case 'deliverable.logRevision': {
        const c = collab(a.collab);
        const x = del(c, a.id);
        x.rev += 1;
        x.st = 'Changes requested';
        x.notes.push({ t: a.t.trim(), at: new Date() });
        if (c.status === 'Waiting on brand') c.status = 'In production';
        return {};
      }
      case 'plan.save': {
        const existing = a.id ? S.plan.find((x) => x.id === a.id) : undefined;
        const o = existing ?? {
          id: nid(),
          inPortfolio: false,
          t: '',
          st: 'Ideas' as PlanStage,
          pl: 'Instagram' as ContentPlatform,
          date: null,
          cap: '',
          ref: '',
          c: null,
        };
        const wasPublished = o.st === 'Published';
        Object.assign(o, {
          t: a.t.trim(),
          st: a.st,
          pl: a.pl,
          date: parseDateInput(a.date),
          c: Number(a.c) || null,
          cap: a.cap,
          ref: a.ref,
        });
        if (!existing) S.plan.push(o);
        return { publishedNow: o.st === 'Published' && !wasPublished && !o.inPortfolio };
      }
      case 'plan.quickIdea':
        S.plan.push({
          id: nid(),
          t: a.t.trim(),
          st: 'Ideas',
          pl: 'Instagram',
          date: null,
          cap: '',
          ref: '',
          c: null,
          inPortfolio: false,
        });
        return {};
      case 'plan.delete':
        S.plan = S.plan.filter((x) => x.id !== a.id);
        return {};
      case 'plan.toPortfolio': {
        const it = S.plan.find((x) => x.id === a.id);
        if (!it) return {};
        S.work.unshift({
          id: nid(),
          kind: it.pl === 'YouTube' ? 'YouTube' : 'Reel',
          title: it.t,
          views: null,
          rec: null,
          feat: false,
          cs: false,
          c: TILE_COLOURS[S.work.length % 6]!,
        });
        it.inPortfolio = true;
        return {};
      }
      case 'interest.toggle':
        S.notifyMe[a.key] = !S.notifyMe[a.key];
        return { saved: S.notifyMe[a.key] };
      case 'interest.survey':
        return {};
      case 'invoice.create': {
        const i = createInvoice({
          b: Number(a.b) || null,
          client: a.client.trim(),
          c: Number(a.c) || null,
          desc: a.desc.trim(),
          amt: Number(a.amt),
          gst: Number(a.gst),
          tds: Number(a.tds) || 0,
          due: parseDateInput(a.due),
        });
        return { invoiceNo: i.no };
      }
      case 'payment.record': {
        const i = S.invoices.find((x) => x.id === a.invoice);
        if (!i) throw new Error('Invoice not found');
        i.pays.push({ a: Number(a.a), at: parseDateInput(a.at) || new Date(), mode: a.mode as PaymentMode });
        return { balance: invoiceBalance(i), fullyPaid: invoiceBalance(i) === 0 };
      }
      case 'reminder.logCopy':
        S.invoices.find((x) => x.id === a.invoice)?.rem.push({ at: new Date(), ch: 'Copied' });
        return {};
      case 'expense.create':
        S.expenses.push({ id: nid(), d: new Date(), t: a.t.trim(), a: Number(a.a), c: Number(a.c) || null });
        return {};
      case 'connection.request':
        S.conn.outgoing.push({ id: nid(), to: a.to, at: new Date(), note: a.note.trim() });
        return {};
      case 'connection.accept': {
        const r = S.conn.incoming.find((x) => x.id === a.id);
        S.conn.incoming = S.conn.incoming.filter((x) => x.id !== a.id);
        if (r) S.conn.connected.push(r.from);
        return { personName: S.people.find((x) => x.id === r?.from)?.name ?? '' };
      }
      case 'connection.decline':
        S.conn.incoming = S.conn.incoming.filter((x) => x.id !== a.id);
        return {};
      case 'connection.withdraw':
        S.conn.outgoing = S.conn.outgoing.filter((x) => x.id !== a.id);
        return {};
      case 'connection.remove':
        S.conn.connected = S.conn.connected.filter((x) => x !== a.person);
        return {};
      case 'saved.toggle': {
        const s = S.conn.saved;
        const k = s.indexOf(a.person);
        if (k > -1) s.splice(k, 1);
        else s.push(a.person);
        return { saved: k === -1 };
      }
      case 'block.add':
        blockPerson(a.person);
        return {};
      case 'block.remove':
        S.conn.blocked = S.conn.blocked.filter((x) => x !== a.person);
        return {};
      case 'collabRequest.send':
        S.creq.unshift({
          id: nid(),
          dir: 'out',
          who: a.to,
          type: a.kind as WorkspaceData['creq'][number]['type'],
          idea: a.idea.trim(),
          when: a.when || 'Flexible',
          budget: a.budget as WorkspaceData['creq'][number]['budget'],
          status: 'Pending',
          at: new Date(),
        });
        return {};
      case 'collabRequest.accept': {
        const r = S.creq.find((x) => x.id === a.id);
        if (!r) return {};
        r.status = 'Accepted';
        if (!S.conn.connected.includes(r.who)) S.conn.connected.push(r.who);
        return a.track ? { collabId: trackCreq(r.id).id } : {};
      }
      case 'collabRequest.decline': {
        const r = S.creq.find((x) => x.id === a.id);
        if (r) r.status = 'Declined';
        return {};
      }
      case 'collabRequest.withdraw': {
        const r = S.creq.find((x) => x.id === a.id);
        if (r) r.status = 'Cancelled';
        return {};
      }
      case 'collabRequest.track':
        return { collabId: trackCreq(a.id).id };
      case 'profile.update':
        Object.assign(S.me, a.patch);
        return {};
      case 'link.add':
        if (!HTTPS_URL.test(a.u) || S.links.length >= 10) throw new Error('Invalid link');
        S.links.push({ id: nid(), t: a.t.trim(), u: a.u.trim(), on: true });
        return {};
      case 'link.toggle': {
        const l = S.links.find((x) => x.id === a.id);
        if (l) l.on = a.on;
        return {};
      }
      case 'link.move':
        move(S.links, a.id, a.by);
        return {};
      case 'link.delete':
        S.links = S.links.filter((x) => x.id !== a.id);
        return {};
      case 'service.add':
        S.services.push({ id: nid(), n: a.n.trim(), d: a.d, from: Number(a.from) || 0 });
        return {};
      case 'service.delete':
        S.services = S.services.filter((x) => x.id !== a.id);
        return {};
      case 'audience.save': {
        const rows = a.rows
          .split('\n')
          .map((l) => l.split(':'))
          .filter((p) => p.length >= 2 && p[0]!.trim())
          .map((p) => [p[0]!.trim(), p.slice(1).join(':').trim()] as [string, string]);
        S.audience = { src: a.src, at: parseDateInput(a.at) || new Date(), rows };
        return {};
      }
      case 'visibility.set':
        S.vis[a.key] = a.value;
        return {};
      case 'work.add': {
        const featCount = S.work.filter((w) => w.feat).length;
        S.work.unshift({
          id: nid(),
          kind: a.kind as WorkKind,
          title: a.title.trim(),
          views: a.views ? Number(a.views) : null,
          rec: parseDateInput(a.rec),
          feat: a.feat && featCount < 6,
          cs: false,
          c: TILE_COLOURS[S.work.length % 6]!,
        });
        return { setupCompleted: checkSetupDone() };
      }
      case 'work.toggleFeatured': {
        const w = S.work.find((x) => x.id === a.id);
        if (!w) return {};
        if (!w.feat && S.work.filter((x) => x.feat).length >= 6) throw new Error('You can feature up to 6 pieces.');
        w.feat = !w.feat;
        return { setupCompleted: checkSetupDone() };
      }
      case 'work.toggleCaseStudy': {
        const w = S.work.find((x) => x.id === a.id);
        if (w) w.cs = !w.cs;
        return {};
      }
      case 'work.move':
        move(S.work, a.id, a.by);
        return {};
      case 'work.delete':
        S.work = S.work.filter((x) => x.id !== a.id);
        return {};
      case 'notification.read': {
        const n = S.notif.find((x) => x.id === a.id);
        if (n) n.read = true;
        return {};
      }
      case 'notification.readAll':
        S.notif.forEach((n) => {
          n.read = true;
        });
        return {};
      case 'settings.invoicing':
        S.set.prefix = a.prefix || 'INV-';
        S.set.payDays = Math.max(0, Number(a.payDays) || 15);
        S.set.gstReg = a.gstReg;
        S.set.pay = {
          upi: a.upi,
          holder: a.holder,
          bank: a.bank,
          acct: a.acct,
          ifsc: a.acct ? a.ifsc : '',
          pan: a.pan,
          gstin: a.gstin,
        };
        return {};
      case 'settings.followDays':
        S.set.followDays = Math.max(1, Number(a.value) || 3);
        return {};
      case 'settings.account':
        S.me.name = a.name.trim() || S.me.name;
        return {};
      case 'notificationPref.set':
        S.notify[a.key][a.channel] = a.value;
        return {};
      case 'setup.shared':
        S.setup.shared = true;
        return { setupCompleted: checkSetupDone() };
      case 'setup.hide':
        S.setup.hidden = true;
        return {};
      case 'setupCall.request':
        S.setup.call = true;
        return { setupCompleted: checkSetupDone() };
      case 'feedback.send':
        S.feedback.push({ k: a.k, m: a.m.trim(), ok: a.ok, page: a.page, at: new Date() });
        return {};
      case 'privacy.request':
        return {};
      case 'profile.publish':
        if (!a.consent) throw new Error('Agree to publication first.');
        S.acct = 'review';
        return {};
    }
  }

  function exportCsv(): string {
    const model = m();
    const rows: (string | number)[][] = [['type', 'with', 'title', 'stage_or_status', 'value_inr']];
    S.deals.forEach((d) => rows.push(['deal', model.brandName(d.b), d.title, d.stage, d.value]));
    S.collabs.forEach((c) => rows.push(['collaboration', model.collabName(c), c.title, c.status, c.value]));
    S.invoices.forEach((i) =>
      rows.push(['invoice', model.invoiceClient(i), i.no + ' ' + i.desc, model.status(i), invoiceTotal(i)])
    );
    model
      .barterCollabs()
      .forEach((c) =>
        rows.push([
          'barter',
          model.collabName(c),
          c.barter!.item,
          c.barter!.received ? 'Received' : 'Not received',
          c.barter!.value,
        ])
      );
    S.plan.forEach((p) => rows.push(['content', p.pl, p.t, p.st, '']));
    return rows.map((r) => r.map((x) => '"' + String(x).replace(/"/g, '""') + '"').join(',')).join('\n');
  }

  return {
    demo: true,
    load: () => Promise.resolve(structuredClone(S)),
    act: (action) => {
      try {
        return Promise.resolve(apply(action));
      } catch (e) {
        return Promise.reject(e);
      }
    },
    exportCsv: () => Promise.resolve(exportCsv()),
    demoControls: {
      setMode(mode) {
        const acct = S.acct;
        S = mode === 'fresh' ? makeFresh(now) : makeSample(now);
        S.acct = acct;
      },
      setAccount(acct: AccountState) {
        S.acct = acct;
      },
    },
  };
}
