// Small presentational helpers with the exact markup of the legacy string helpers (WS L260–262, L633–641).
import type { ReactNode } from 'react';
import { Badge, Icon } from '@grovyn/ui';

export { Badge, Icon };

export function Head({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <header className="ph">
      <div>
        <h1>{title}</h1>
        {desc ? <p>{desc}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </header>
  );
}

export function Seg<T extends string>({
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
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function DTabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="dtabs" role="group">
      {options.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {sub || ''}
      {action ? <div className="mt">{action}</div> : null}
    </div>
  );
}

export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="card kpi">
      <div className="l">{label}</div>
      <b>{value}</b>
      <div className="s">{sub}</div>
    </div>
  );
}

export function FoundingBadge({ show }: { show: boolean }) {
  return show ? <span className="fb-badge">★ Founding Creator</span> : null;
}

export function Options({ list }: { list: readonly string[] }) {
  return (
    <>
      {list.map((x) => (
        <option key={x} value={x}>
          {x}
        </option>
      ))}
    </>
  );
}

/** Legacy drawer header `dhead` (WS L641). */
export function DrawerHead({
  kicker,
  title,
  sub,
  right,
  onClose,
}: {
  kicker: string;
  title: string;
  sub?: ReactNode;
  right?: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="row btw">
      <div className="grow">
        <p className="xs mut" style={{ fontWeight: 700, letterSpacing: '.08em', margin: 0 }}>
          {kicker}
        </p>
        <h2 style={{ margin: '2px 0 0', fontSize: '1.3rem' }}>{title}</h2>
        {sub ? (
          <p className="sm mut" style={{ margin: '2px 0 0' }}>
            {sub}
          </p>
        ) : null}
      </div>
      {right}
      <button className="ib" type="button" aria-label="Close" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** Legacy confetti (WS L484); skipped for reduced motion. Cosmetic, only after a write resolved. */
export function confetti(): void {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#D6FF3F', '#FF4A1C', '#2A3BF5', '#16130E', '#FFD3C5'];
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 70; i++) {
    const el = document.createElement('i');
    el.style.left = (Math.random() * 100).toFixed(1) + '%';
    el.style.background = colors[i % colors.length]!;
    el.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
    el.style.setProperty('--dx', Math.round(Math.random() * 240 - 120) + 'px');
    el.style.setProperty('--r', Math.round(Math.random() * 900) + 'deg');
    box.appendChild(el);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2600);
}
