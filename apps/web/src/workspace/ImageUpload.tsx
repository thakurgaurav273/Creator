// One image upload: ask for a presigned URL, PUT the file straight to object storage, confirm, then wait for the
// worker to check and resize it. The id is handed to the caller only once the image is READY.
import { useState } from 'react';
import type { UploadRequest } from '@grovyn/api-client';
import { ApiError, client, errorMessage } from '../api';
import { useWs } from './context';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const MAX_BYTES = 10 * 1024 * 1024;

async function upload(file: File, purpose: UploadRequest['purpose']): Promise<string> {
  const contentType = TYPES.find((t) => t === file.type);
  if (!contentType) throw new Error('Choose a JPEG, PNG or WebP image.');
  if (file.size > MAX_BYTES) throw new Error('Choose an image under 10 MB.');
  const ticket = await client.createUpload({ body: { purpose, contentType, bytes: file.size } });
  const put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: file });
  if (!put.ok) throw new Error("The image didn't upload. Try again.");
  await client.confirmUpload({ id: ticket.id });
  for (let i = 0; i < 60; i++) {
    const media = await client.getMyMedia({ id: ticket.id });
    if (media.status === 'READY') return ticket.id;
    if (media.status === 'REJECTED') throw new Error('That file could not be used. Choose a clear image at least 100 pixels on each side.');
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('The image is still being processed. Try again in a minute.');
}

export function ImageUpload({
  label,
  purpose,
  onReady,
}: {
  label: string;
  purpose: UploadRequest['purpose'];
  /** Attaches the finished image; runs through ws.run, so screens refresh and errors show as a toast. */
  onReady: (mediaId: string) => Promise<unknown>;
}) {
  const ws = useWs();
  const [busy, setBusy] = useState(false);
  return (
    <label className="btn sm">
      {busy ? 'Uploading…' : label}
      <input
        type="file"
        accept={TYPES.join(',')}
        aria-label={label}
        className="sr-only"
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          let id: string;
          try {
            id = await upload(file, purpose);
          } catch (err) {
            ws.toast(err instanceof ApiError || !(err instanceof Error) ? errorMessage(err) : err.message, true);
            setBusy(false);
            return;
          }
          try {
            await ws.run(() => onReady(id));
            ws.toast('Image saved.');
          } catch {
            /* the toast says why */
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}
