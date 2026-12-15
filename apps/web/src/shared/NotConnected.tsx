import { CONTACT_EMAIL } from '@grovyn/contracts';

/** A full-page message in the workspace gate layout (the workspace could not load). */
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
