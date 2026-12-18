// Opportunities from brands: draft, publish, close, and decide on the applications. Creators see them only while
// the `opportunities` feature flag is on.
import { useState } from 'react';
import type { AdminOpportunity } from '@grovyn/api-client';
import { DataTable, EmptyState, ModalShell, StatusBadge } from '../components/Primitives';
import { Foot, useSubmit } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';

export function OpportunitiesView() {
  const c = useConsole();
  const q = useApi(keys.of('listOpportunitiesAdmin'), () => client.listOpportunitiesAdmin({ query: {} }));
  const [open, setOpen] = useState<string | null>(null);
  const move = async (o: AdminOpportunity, what: 'publish' | 'close' | 'reopen') => {
    const call = { publish: client.publishOpportunity, close: client.closeOpportunity, reopen: client.reopenOpportunity };
    try {
      await c.run(() => call[what]({ id: o.id, body: { version: o.version } }));
      c.toast('Saved.');
    } catch (e) {
      c.toast(errorMessage(e));
    }
  };
  return (
    <>
      <div className="row">
        <button className="btn pri" type="button" onClick={() => c.openModal(<FormModal />)}>
          New opportunity
        </button>
      </div>
      <section className="card flush mt">
        {!q.data ? (
          q.isPending ? (
            <p className="sm mut" style={{ padding: 16 }}>
              Loading…
            </p>
          ) : (
            <EmptyState title="We couldn't load the opportunities." sub={errorMessage(q.error)} />
          )
        ) : q.data.items.length ? (
          <DataTable
            headers={['Brand', 'Title', 'Apply by', 'Status', 'Applications', '']}
            rows={q.data.items.map((o) => ({
              key: o.id,
              cells: [
                o.brandDisplayName,
                o.title,
                o.applyBy,
                <StatusBadge status={o.status} key="s" />,
                <button className="btn sm" type="button" key="a" onClick={() => setOpen(o.id)}>
                  {o.applications} to view
                </button>,
                <span className="row" key="m" style={{ flexWrap: 'nowrap' }}>
                  <button className="btn sm" type="button" onClick={() => c.openModal(<FormModal o={o} />)}>
                    Edit
                  </button>
                  <button
                    className="btn sm"
                    type="button"
                    onClick={() =>
                      void move(o, o.status === 'DRAFT' ? 'publish' : o.status === 'OPEN' ? 'close' : 'reopen')
                    }
                  >
                    {o.status === 'DRAFT' ? 'Publish' : o.status === 'OPEN' ? 'Close' : 'Reopen'}
                  </button>
                </span>,
              ],
            }))}
          />
        ) : (
          <EmptyState title="No opportunities yet." sub="Create one, check it, then publish it." />
        )}
      </section>
      {open ? <Applications key={open} id={open} /> : null}
    </>
  );
}

function Applications({ id }: { id: string }) {
  const c = useConsole();
  const q = useApi(keys.of('listOpportunityApplicationsAdmin', id), () => client.listOpportunityApplicationsAdmin({ id }));
  const set = async (applicationId: string, status: 'SHORTLISTED' | 'NOT_SELECTED') => {
    try {
      await c.run(() => client.setOpportunityApplicationStatus({ id: applicationId, body: { status } }));
      c.toast('Saved.');
    } catch (e) {
      c.toast(errorMessage(e));
    }
  };
  return (
    <section className="card mt">
      <h2>Applications</h2>
      {q.data?.items.length ? (
        q.data.items.map((a) => (
          <div className="row btw mt" key={a.id}>
            <p className="sm">
              <b>{a.creator.displayName}</b> · {a.statusLabel}
              <br />
              {a.pitch}
            </p>
            {a.status === 'WITHDRAWN' ? null : (
              <span className="row">
                <button className="btn sm" type="button" onClick={() => void set(a.id, 'SHORTLISTED')}>
                  Shortlist
                </button>
                <button className="btn sm" type="button" onClick={() => void set(a.id, 'NOT_SELECTED')}>
                  Not selected
                </button>
              </span>
            )}
          </div>
        ))
      ) : (
        <p className="sm mut">{q.isPending ? 'Loading…' : 'No applications yet.'}</p>
      )}
    </section>
  );
}

function FormModal({ o }: { o?: AdminOpportunity }) {
  const c = useConsole();
  const [brand, setBrand] = useState(o?.brandDisplayName ?? '');
  const [title, setTitle] = useState(o?.title ?? '');
  const [description, setDescription] = useState(o?.description ?? '');
  const [applyBy, setApplyBy] = useState(o?.applyBy ?? '');
  const s = useSubmit(
    () => {
      const body = { brandDisplayName: brand.trim(), title: title.trim(), description: description.trim(), applyBy };
      return o
        ? client.updateOpportunity({ id: o.id, body: { ...body, version: o.version } })
        : client.createOpportunity({ body });
    },
    o ? 'Saved.' : 'Draft saved. Publish it when it is ready.'
  );
  const field = (idAttr: string, label: string, value: string, set: (v: string) => void, type = 'text') => (
    <>
      <label className="lbl" htmlFor={idAttr}>
        {label}
      </label>
      <input className="in" id={idAttr} type={type} value={value} onChange={(e) => set(e.target.value)} />
    </>
  );
  return (
    <ModalShell
      title={o ? 'Edit opportunity' : 'New opportunity'}
      onClose={c.closeModal}
      onSubmit={() => {
        if (!brand.trim() || !title.trim() || !description.trim() || !applyBy) return c.toast('Fill in every field.');
        void s.submit();
      }}
      body={
        <>
          {field('op1', 'Brand name shown to creators', brand, setBrand)}
          {field('op2', 'Title', title, setTitle)}
          <label className="lbl" htmlFor="op3">
            What the brand is looking for
          </label>
          <textarea className="in" id="op3" value={description} onChange={(e) => setDescription(e.target.value)} />
          {field('op4', 'Apply by', applyBy, setApplyBy, 'date')}
        </>
      }
      footer={<Foot busy={s.busy} label={o ? 'Save' : 'Save draft'} />}
    />
  );
}
