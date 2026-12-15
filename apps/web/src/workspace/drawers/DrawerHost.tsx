import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useWs } from '../context';
import { DealDrawer } from './DealDrawer';
import { BrandDrawer } from './BrandDrawer';
import { CollabDrawer } from './CollabDrawer';
import { PersonDrawer } from './PersonDrawer';

/** The legacy `aside#drawer` (WS L194). Improved: focus moves into the drawer and Tab stays inside it. */
export function DrawerHost() {
  const { drawer } = useWs();
  const ref = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (drawer) {
      if (!opener.current) opener.current = document.activeElement as HTMLElement | null;
      ref.current?.focus({ preventScroll: true });
    } else if (opener.current) {
      opener.current.focus?.({ preventScroll: true });
      opener.current = null;
    }
  }, [drawer]);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = Array.from(
      ref.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
      )
    ).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  let body = null;
  if (drawer?.kind === 'deal') body = <DealDrawer id={drawer.id} />;
  if (drawer?.kind === 'brand') body = <BrandDrawer id={drawer.id} />;
  if (drawer?.kind === 'collab') body = <CollabDrawer id={drawer.id} />;
  if (drawer?.kind === 'person') body = <PersonDrawer slug={drawer.slug} />;
  return (
    <aside
      className={'drawer' + (drawer ? ' open' : '')}
      id="drawer"
      aria-label="Details"
      aria-hidden={!drawer}
      tabIndex={-1}
      ref={ref}
      onKeyDown={onKeyDown}
      style={{ outline: 'none' }}
    >
      {body}
    </aside>
  );
}
