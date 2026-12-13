import type { AuditRecord } from '../types';
import { fDT } from '../utils/helpers';
import { DataTable } from '../components/Primitives';

const AUDIT_CATS = ['Auth', 'Decisions', 'Enquiries', 'Privacy', 'Settings', 'Exports', 'Team'];

export function AuditView({
  audit,
  category,
  query,
  onCategoryChange,
  onQueryChange,
}: {
  audit: AuditRecord[];
  category: string;
  query: string;
  onCategoryChange: (c: string) => void;
  onQueryChange: (q: string) => void;
}) {
  const q = query.toLowerCase();
  const list = audit.filter(
    (a) =>
      (category === 'all' || a.cat === category) &&
      (!q || `${a.actor} ${a.action} ${a.subject}`.toLowerCase().includes(q))
  );

  return (
    <>
      <div className="row" style={{ margin: '-6px 0 14px' }}>
        <select
          className="in"
          style={{ width: 'auto' }}
          value={category}
          onChange={(e) => onCategoryChange(e.target.value)}
          aria-label="Event category"
        >
          <option value="all">All events</option>
          {AUDIT_CATS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <input
          className="in audit-search-w"
          placeholder="Person, action or reference"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label="Filter audit log"
        />
        <span className="xs mut">
          Append-only. Never contains passwords, tokens or document contents.
        </span>
      </div>

      <section className="card flush">
        <DataTable
          headers={['When', 'Who', 'Category', 'Action', 'Subject', 'Network']}
          rows={list.slice(0, 60).map((a, idx) => ({
            key: `${a.at.getTime()}-${idx}`,
            cells: [
              fDT(a.at),
              a.actor,
              a.cat,
              <code className="sm" key="act">
                {a.action}
              </code>,
              <span className="sm" key="sub">
                {a.subject}
              </span>,
              <span className="xs mut" key="ip">
                {a.ip}
              </span>,
            ],
          }))}
        />
      </section>
    </>
  );
}
