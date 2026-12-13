import type { PrivacyRecord } from '../types';
import { DAY, fD, W } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, StatusBadge } from '../components/Primitives';

export function PrivacyView({
  privacy,
  now,
  onOpenPrivacy,
}: {
  privacy: PrivacyRecord[];
  now: Date;
  onOpenPrivacy: (id: number) => void;
}) {
  return (
    <>
      <div className="flag w">
        <Icon name="alert" />
        <span>
          The response target below is an internal working target, not a legal deadline. Confirm the
          applicable timelines under the DPDP Act and Rules, and their commencement dates, with
          counsel.
        </span>
      </div>

      <section className="card flush">
        <DataTable
          headers={[
            'Request',
            'Type',
            'From',
            'Received',
            'Identity check',
            'Owner',
            'Internal target',
            'Status',
          ]}
          rows={privacy.map((p) => {
            const due = new Date(p.at.getTime() + 15 * DAY);
            return {
              key: p.id,
              cells: [
                <b key="ref">{p.ref}</b>,
                W(p.type),
                <span className="sm" key="em">
                  {p.email}
                </span>,
                fD(p.at),
                p.idCheck === 'Pending' ? (
                  <Badge text="Pending" cls="wn" key="id" />
                ) : (
                  <Badge text="Done" cls="ok" key="id" />
                ),
                p.owner || '–',
                p.status === 'COMPLETED' ? (
                  '–'
                ) : (
                  <Badge text={fD(due)} cls={due < now ? 'bd' : ''} key="due" />
                ),
                <StatusBadge status={p.status} key="st" />,
              ],
            };
          })}
          onRowClick={(idx) => onOpenPrivacy(privacy[idx].id)}
        />
      </section>
    </>
  );
}
