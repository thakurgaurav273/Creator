import type { CreatorRecord } from '../types';
import { fD, ini } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, SegControl, StatusBadge } from '../components/Primitives';

export function CreatorsView({
  creators,
  filter,
  query,
  page,
  canExport,
  onFilterChange,
  onQueryChange,
  onPageChange,
  onOpenCreator,
  onExportCsv,
}: {
  creators: CreatorRecord[];
  filter: string;
  query: string;
  page: number;
  canExport: boolean;
  onFilterChange: (f: string) => void;
  onQueryChange: (q: string) => void;
  onPageChange: (p: number) => void;
  onOpenCreator: (id: number) => void;
  onExportCsv: () => void;
}) {
  const ps = 8;
  const pages = Math.max(1, Math.ceil(creators.length / ps));
  const safePage = Math.min(page, pages);
  const pg = creators.slice((safePage - 1) * ps, safePage * ps);

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={filter}
          options={[
            ['all', 'All'],
            ['PUBLISHED', 'Published'],
            ['IN_REVIEW', 'In review'],
            ['DRAFT', 'Setup pending'],
            ['featured', 'Featured'],
            ['suspended', 'Suspended'],
          ]}
          onChange={onFilterChange}
        />
        <div className="row" style={{ flex: '1 1 auto', justifyContent: 'flex-end' }}>
          <input
            className="in search-w"
            placeholder="Name, link or creator ID"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            aria-label="Search creators"
          />
          {canExport && (
            <button className="btn" type="button" onClick={onExportCsv}>
              <Icon name="dl" size={14} />
              Export CSV
            </button>
          )}
        </div>
      </div>

      <section className="card flush">
        <DataTable
          headers={[
            'Creator',
            'Category',
            'City',
            'Profile',
            'Account',
            'Ownership verified',
            '#Complete',
            'Joined',
          ]}
          rows={pg.map((c) => ({
            key: c.id,
            cells: [
              <div className="row" style={{ flexWrap: 'nowrap' }} key="creator">
                <div className="av s">{ini(c.name)}</div>
                <span>
                  <b>{c.name}</b>
                  <br />
                  <span className="xs mut">
                    {c.cid} · {c.slug}
                  </span>
                </span>
              </div>,
              c.cat,
              c.city,
              <span key="prof">
                <StatusBadge status={c.status} />
                {c.edits.length > 0 && (
                  <>
                    {' '}
                    <Badge text="Edited" cls="wn" />
                  </>
                )}
              </span>,
              <StatusBadge status={c.user} key="acc" />,
              `${c.socials.filter((s) => s.ver).length} of ${c.socials.length}`,
              `${c.complete}%`,
              fD(c.joined),
            ],
          }))}
          onRowClick={(idx) => onOpenCreator(pg[idx].id)}
        />
        <div className="pager">
          <span>
            {creators.length} creators · page {safePage} of {pages}
          </span>
          <div className="row">
            <button
              className="btn sm"
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
            >
              Previous
            </button>
            <button
              className="btn sm"
              type="button"
              disabled={safePage >= pages}
              onClick={() => onPageChange(safePage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
