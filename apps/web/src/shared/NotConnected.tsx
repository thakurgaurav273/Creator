import { CONTACT_EMAIL } from '@grovyn/contracts';

/** Honest state shown while the API does not exist yet. Uses the workspace gate layout. */
export function NotConnected({ title, body }: { title: string; body: string }) {
  return (
    <div className="gate" id="gate">
      <div className="row btw">
        <a className="logo" href="/" style={{ paddingLeft: 0 }}>
          GROVYN<span>✱</span>
        </a>
      </div>
      <h1>{title}</h1>
      <p className="lead2">{body}</p>
      <p className="sm mut mt">
        Questions? Email <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>.
      </p>
    </div>
  );
}
