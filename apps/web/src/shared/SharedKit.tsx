// Public view of a media kit opened from the creator's private link (/kit/:token).
import { useParams } from 'react-router';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/workspace.css?inline';
import { client, keys, useApi } from '../api';
import { KitSheet } from '../workspace/KitSheet';

export function SharedKitPage() {
  useStyleSheet('workspace', css);
  const { token = '' } = useParams();
  const q = useApi(keys.of('getSharedMediaKit', token), () => client.getSharedMediaKit({ token }), { retry: false });
  return (
    <main className="gate" id="gate">
      {q.data ? (
        <KitSheet k={q.data} />
      ) : (
        <p className="sm mut" role="status">
          {q.isPending ? 'Loading…' : 'This link is no longer active. Ask the creator for a new one.'}
        </p>
      )}
    </main>
  );
}
