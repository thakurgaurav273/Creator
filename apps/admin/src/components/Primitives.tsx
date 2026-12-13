import React, { useEffect, useRef } from 'react';
import type { CreatorRecord } from '../types';
import { fD, ini, TONE, W } from '../utils/helpers';
import { Icon } from './Icon';

export function StatusBadge({ status }: { status: string }) {
  const tone = TONE[status] || '';
  return <span className={`bdg ${tone}`.trim()}>{W(status)}</span>;
}

export function Badge({ text, cls = '' }: { text: string; cls?: string }) {
  return <span className={`bdg ${cls}`.trim()}>{text}</span>;
}

export function PageHead({
  title,
  desc,
  actions,
}: {
  title: string;
  desc?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="ph">
      <div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function SegControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="group">
      {options.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SubTabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="tabs2" role="group">
      {options.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {sub || ''}
    </div>
  );
}

export function HBar({
  rows,
  max,
  lime = false,
}: {
  rows: [string, number][];
  max: number;
  lime?: boolean;
}) {
  return (
    <>
      {rows.map(([label, val]) => (
        <div className="hb" key={label}>
          <span>{label}</span>
          <div className={`bar${lime ? ' l' : ''}`}>
            <span style={{ width: `${max ? (val / max) * 100 : 0}%` }} />
          </div>
          <b className="n">{val}</b>
        </div>
      ))}
    </>
  );
}

export function DataTable({
  headers,
  rows,
  onRowClick,
}: {
  headers: string[];
  rows: { key: string | number; cells: React.ReactNode[] }[];
  onRowClick?: (index: number) => void;
}) {
  if (!rows.length) {
    return <EmptyState title="Nothing here." sub="Try a different filter." />;
  }
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => {
              const isNum = h.startsWith('#');
              return (
                <th key={i} className={isNum ? 'n' : undefined}>
                  {isNum ? h.slice(1) : h}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr
              key={row.key}
              className={onRowClick ? 'clk' : undefined}
              onClick={onRowClick ? () => onRowClick(idx) : undefined}
            >
              {row.cells.map((cell, ci) => (
                <td key={ci} className={headers[ci]?.startsWith('#') ? 'n' : undefined}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MiniProfile({ creator }: { creator: CreatorRecord }) {
  return (
    <div className="mini">
      <div className="cv" />
      <div className="bd">
        <div className="av">{ini(creator.name)}</div>
        <h3 style={{ marginTop: 6 }}>{creator.name}</h3>
        <p className="xs mut">
          {creator.cat} · {creator.city}
        </p>
        <p className="sm">{creator.headline}</p>
        <div className="row" style={{ gap: 4 }}>
          {creator.socials.map((s) => (
            <Badge
              key={s.p}
              text={`${s.p} ${s.h}`}
              cls={s.ver ? 'ok' : 'dash'}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function VerTable({ creator }: { creator: CreatorRecord }) {
  const pub =
    creator.status === 'PUBLISHED' ? (
      <Badge text={`Published ${fD(creator.publishedAt)}`} cls="ok" />
    ) : creator.status === 'UNPUBLISHED' ? (
      <Badge text="Unpublished" cls="dash" />
    ) : (
      <Badge text="Not published" cls="dash" />
    );

  return (
    <table className="vt">
      <tbody>
        <tr>
          <td>Email confirmation</td>
          <td>
            <Badge text={`Confirmed ${fD(creator.emailAt)}`} cls="ok" />
          </td>
        </tr>
        {creator.socials.map((s) => (
          <tr key={s.p}>
            <td>{s.p} ownership</td>
            <td>
              {s.ver ? (
                <>
                  <Badge text="Verified" cls="ok" />{' '}
                  <span className="xs mut">
                    {s.ver.m} · {s.ver.by} · {fD(s.ver.at)}
                  </span>
                </>
              ) : (
                <>
                  <Badge text="Not verified" cls="dash" />{' '}
                  <span className="xs mut">Added by creator</span>
                </>
              )}
            </td>
          </tr>
        ))}
        <tr>
          <td>Profile quality review</td>
          <td>
            {creator.reviewed ? (
              <>
                <Badge text="Passed" cls="ok" />{' '}
                <span className="xs mut">
                  {creator.reviewed.by} · {fD(creator.reviewed.at)}
                </span>
              </>
            ) : creator.status === 'CHANGES_REQUESTED' ? (
              <Badge text="Changes requested" cls="wn" />
            ) : creator.status === 'IN_REVIEW' ? (
              <Badge text="Waiting" cls="wn" />
            ) : (
              <Badge text="Not started" cls="dash" />
            )}
          </td>
        </tr>
        <tr>
          <td>Publication</td>
          <td>{pub}</td>
        </tr>
        <tr>
          <td>Edits since last check</td>
          <td>
            {creator.edits.length ? (
              <Badge text={`${creator.edits.length} changes`} cls="wn" />
            ) : (
              <Badge text="None" cls="dash" />
            )}
          </td>
        </tr>
        <tr>
          <td>Account</td>
          <td>
            <StatusBadge status={creator.user} />
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function DrawerHeader({
  kicker,
  title,
  extra,
  onClose,
}: {
  kicker: string;
  title: string;
  extra?: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="row btw">
      <div>
        <p className="xs mut" style={{ fontWeight: 700, letterSpacing: '.08em', margin: 0 }}>
          {kicker}
        </p>
        <h2 style={{ margin: '2px 0 0', fontSize: '1.25rem' }}>{title}</h2>
      </div>
      <div className="row">
        {extra}
        <button className="ib" type="button" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}

export function ModalShell({
  title,
  onClose,
  onSubmit,
  body,
  footer,
}: {
  title: string;
  onClose: () => void;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
  body: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-box" ref={boxRef}>
        <form
          noValidate
          style={{ display: 'flex', flexDirection: 'column', maxHeight: '90dvh' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (onSubmit) onSubmit(e);
          }}
        >
          <div className="mh">
            <h2>{title}</h2>
            <button type="button" className="ib" onClick={onClose} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <div className="mb">{body}</div>
          {footer && <div className="mf">{footer}</div>}
        </form>
      </div>
    </div>
  );
}

export interface CommandItem {
  kind: string;
  label: string;
  run: () => void;
}

export function CommandPalette({
  open,
  query,
  items,
  activeIndex,
  onQueryChange,
  onActiveChange,
  onSelect,
  onClose,
}: {
  open: boolean;
  query: string;
  items: CommandItem[];
  activeIndex: number;
  onQueryChange: (q: string) => void;
  onActiveChange: (i: number) => void;
  onSelect: (item: CommandItem) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  if (!open) return null;

  const shown = items.slice(0, 12);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search everything"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-box">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onActiveChange((activeIndex + 1) % Math.max(1, shown.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              onActiveChange((activeIndex - 1 + Math.max(1, shown.length)) % Math.max(1, shown.length));
            } else if (e.key === 'Enter' && shown[activeIndex]) {
              e.preventDefault();
              onSelect(shown[activeIndex]);
            }
          }}
          placeholder="Search applications, creators, enquiries, cases by name or reference"
          autoComplete="off"
        />
        <div className="res">
          {shown.length ? (
            shown.map((it, i) => (
              <button
                key={`${it.kind}-${it.label}-${i}`}
                type="button"
                aria-selected={i === activeIndex}
                onClick={() => onSelect(it)}
              >
                <span className="xs mut" style={{ width: 90, flex: 'none' }}>
                  {it.kind}
                </span>
                <span className="sm">{it.label}</span>
              </button>
            ))
          ) : (
            <p className="sm mut" style={{ padding: 10 }}>
              No matches.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
