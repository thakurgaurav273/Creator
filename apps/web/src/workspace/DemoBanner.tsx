import type { AccountState } from '@grovyn/contracts';
import { useWs } from './context';

/** Dev-only switches from the legacy prototype banner (WS L170–174). Rendered only for the demo adapter. */
export function DemoBanner() {
  const ws = useWs();
  const controls = ws.source.demoControls;
  if (!controls) return null;
  return (
    <div className="proto" role="note">
      <span>
        <b>Design prototype.</b> Sample data only. Nothing is saved, no messages are sent, and Grovyn does not process
        payments.
      </span>
      <label>
        View as{' '}
        <select
          id="pmode"
          value={ws.S.mode}
          onChange={async (e) => {
            controls.setMode(e.target.value as 'sample' | 'fresh');
            ws.closeDrawer();
            ws.closeModal();
            ws.resetUi();
            ws.go('today');
            await ws.reload();
            window.scrollTo(0, 0);
            ws.toast(
              e.target.value === 'fresh'
                ? 'Showing what a brand-new creator sees on day one.'
                : 'Showing a working creator with sample data.'
            );
          }}
        >
          <option value="sample">Working creator (sample)</option>
          <option value="fresh">New creator, day one</option>
        </select>
      </label>
      <label>
        Account{' '}
        <select
          id="pacct"
          value={ws.S.acct}
          onChange={async (e) => {
            controls.setAccount(e.target.value as AccountState);
            ws.closeDrawer();
            ws.closeModal();
            await ws.reload();
            window.scrollTo(0, 0);
          }}
        >
          <option value="live">Live</option>
          <option value="pending">Under review</option>
          <option value="changes">Changes requested</option>
          <option value="rejected">Not approved</option>
          <option value="waiting">Waiting room</option>
          <option value="onboarding">Profile setup</option>
          <option value="review">Profile in review</option>
        </select>
      </label>
    </div>
  );
}
