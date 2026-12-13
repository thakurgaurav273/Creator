import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// Object storage behind an interface (BUILD_SPEC §4 Files): S3 API for Cloudflare R2 (production) and SeaweedFS
// (local, CI), an in-memory store for tests. The bucket is private; objects are never served directly to the
// public — the API streams re-encoded variants (modules/media).

export interface PresignedPut {
  url: string;
  /** Headers the client must send with the PUT (they are part of the signature). */
  headers: Record<string, string>;
}

export interface ObjectStorage {
  readonly name: 's3' | 'memory';
  presignPut(key: string, contentType: string, bytes: number, expiresInSeconds: number): Promise<PresignedPut>;
  /** null when the object does not exist. */
  head(key: string): Promise<{ bytes: number; contentType: string | null } | null>;
  /** null when the object does not exist. Throws ObjectTooLargeError past maxBytes. */
  get(key: string, maxBytes: number): Promise<Buffer | null>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export class ObjectTooLargeError extends Error {
  constructor() {
    super('object larger than allowed');
    this.name = 'ObjectTooLargeError';
  }
}

export interface S3Settings {
  endpoint?: string | undefined;
  publicEndpoint?: string | undefined;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

const isMissing = (e: unknown) => {
  const x = e as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return x?.name === 'NoSuchKey' || x?.name === 'NotFound' || x?.$metadata?.httpStatusCode === 404;
};

export function createS3Storage(s: S3Settings): ObjectStorage {
  const make = (endpoint: string | undefined) =>
    new S3Client({
      region: s.region,
      ...(endpoint ? { endpoint } : {}),
      forcePathStyle: s.forcePathStyle,
      credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey },
      // Only checksums the server asks for; R2 and SeaweedFS reject some of the SDK's newer defaults.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  const client = make(s.endpoint);
  const signer = s.publicEndpoint && s.publicEndpoint !== s.endpoint ? make(s.publicEndpoint) : client;
  return {
    name: 's3',
    async presignPut(key, contentType, bytes, expiresIn) {
      const cmd = new PutObjectCommand({ Bucket: s.bucket, Key: key, ContentType: contentType, ContentLength: bytes });
      const url = await getSignedUrl(signer, cmd, { expiresIn, signableHeaders: new Set(['content-type', 'content-length']) });
      return { url, headers: { 'Content-Type': contentType } };
    },
    async head(key) {
      try {
        const r = await client.send(new HeadObjectCommand({ Bucket: s.bucket, Key: key }));
        return { bytes: r.ContentLength ?? 0, contentType: r.ContentType ?? null };
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },
    async get(key, maxBytes) {
      try {
        const r = await client.send(new GetObjectCommand({ Bucket: s.bucket, Key: key }));
        if ((r.ContentLength ?? 0) > maxBytes) throw new ObjectTooLargeError();
        const body = await r.Body?.transformToByteArray();
        if (!body) return null;
        if (body.length > maxBytes) throw new ObjectTooLargeError();
        return Buffer.from(body);
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket: s.bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: s.bucket, Key: key }));
    },
  };
}

export type MemoryStorage = ObjectStorage & {
  objects: Map<string, { body: Buffer; contentType: string }>;
  /** Stands in for the browser's PUT to the presigned URL. */
  putDirect(key: string, body: Buffer, contentType: string): void;
  /** Makes the next n calls fail, as if the storage service were down. */
  failNext: number;
};

export function createMemoryStorage(): MemoryStorage {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const m: MemoryStorage = {
    name: 'memory',
    objects,
    failNext: 0,
    putDirect(key, body, contentType) {
      objects.set(key, { body, contentType });
    },
    async presignPut(key, contentType) {
      check();
      return { url: `memory://${key}`, headers: { 'Content-Type': contentType } };
    },
    async head(key) {
      check();
      const o = objects.get(key);
      return o ? { bytes: o.body.length, contentType: o.contentType } : null;
    },
    async get(key, maxBytes) {
      check();
      const o = objects.get(key);
      if (!o) return null;
      if (o.body.length > maxBytes) throw new ObjectTooLargeError();
      return o.body;
    },
    async put(key, body, contentType) {
      check();
      objects.set(key, { body, contentType });
    },
    async delete(key) {
      check();
      objects.delete(key);
    },
  };
  function check() {
    if (m.failNext > 0) {
      m.failNext--;
      throw new Error('storage unavailable (test)');
    }
  }
  return m;
}

export function storageFromConfig(c: {
  S3_ENDPOINT?: string | undefined;
  S3_PUBLIC_ENDPOINT?: string | undefined;
  S3_REGION: string;
  S3_BUCKET?: string | undefined;
  S3_ACCESS_KEY_ID?: string | undefined;
  S3_SECRET_ACCESS_KEY?: string | undefined;
  S3_FORCE_PATH_STYLE: boolean;
}): ObjectStorage | null {
  if (!c.S3_BUCKET || !c.S3_ACCESS_KEY_ID || !c.S3_SECRET_ACCESS_KEY) return null;
  return createS3Storage({
    endpoint: c.S3_ENDPOINT,
    publicEndpoint: c.S3_PUBLIC_ENDPOINT,
    region: c.S3_REGION,
    bucket: c.S3_BUCKET,
    accessKeyId: c.S3_ACCESS_KEY_ID,
    secretAccessKey: c.S3_SECRET_ACCESS_KEY,
    forcePathStyle: c.S3_FORCE_PATH_STYLE,
  });
}
