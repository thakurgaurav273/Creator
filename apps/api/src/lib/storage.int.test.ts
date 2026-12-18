import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createS3Storage, ObjectTooLargeError, type ObjectStorage } from './storage';

// The S3 adapter against a real S3 API: SeaweedFS, the same image docker-compose uses locally (R2 in production).
// Proves the presigned PUT (signed content type and length), head, get with a size cap, put and delete.
// TEST_S3_ENDPOINT (with TEST_S3_BUCKET, TEST_S3_KEY_ID, TEST_S3_SECRET) uses an S3 server that is already running
// instead of a container, like TEST_PG_ADMIN_URL for the database.

const IMAGE = 'chrislusf/seaweedfs:4.57';
const EXTERNAL = process.env.TEST_S3_ENDPOINT;
const BUCKET = (EXTERNAL && process.env.TEST_S3_BUCKET) || 'grovyn-media-test';
const KEY_ID = (EXTERNAL && process.env.TEST_S3_KEY_ID) || 'grovyntest';
const SECRET = (EXTERNAL && process.env.TEST_S3_SECRET) || 'grovyntestsecret';

let container: StartedTestContainer | undefined;
let storage: ObjectStorage;

const startContainer = async () => {
  container = await new GenericContainer(IMAGE)
    .withCommand(['mini', '-dir=/data', `-bucket=${BUCKET}`, '-master.telemetry=false'])
    .withEnvironment({ AWS_ACCESS_KEY_ID: KEY_ID, AWS_SECRET_ACCESS_KEY: SECRET })
    .withExposedPorts(8333)
    .withWaitStrategy(Wait.forListeningPorts())
    .withStartupTimeout(120_000)
    .start();
  return `http://${container.getHost()}:${container.getMappedPort(8333)}`;
};

beforeAll(async () => {
  storage = createS3Storage({
    endpoint: EXTERNAL ?? (await startContainer()),
    publicEndpoint: undefined,
    region: 'us-east-1',
    bucket: BUCKET,
    accessKeyId: KEY_ID,
    secretAccessKey: SECRET,
    forcePathStyle: true,
  });
  // The S3 gateway answers a little after the port opens.
  for (let i = 0; i < 60; i++) {
    try {
      await storage.head('warm-up');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('SeaweedFS S3 did not become ready');
}, 180_000);
afterAll(async () => container?.stop());

describe('S3 storage (SeaweedFS)', () => {
  it('a browser can PUT to a presigned URL with the signed headers; the API can then read and delete it', async () => {
    const body = Buffer.from('fake image bytes for the storage test');
    const slot = await storage.presignPut('media/test/one', 'image/png', body.length, 900);
    expect(slot.url).toMatch(/X-Amz-Signature=/);
    const put = await fetch(slot.url, { method: 'PUT', headers: slot.headers, body });
    expect(put.status).toBe(200);

    expect(await storage.head('media/test/one')).toEqual({ bytes: body.length, contentType: 'image/png' });
    expect(await storage.get('media/test/one', 1000)).toEqual(body);
    await expect(storage.get('media/test/one', 5)).rejects.toBeInstanceOf(ObjectTooLargeError);

    await storage.put('media/test/one/small.webp', Buffer.from('webp'), 'image/webp');
    expect((await storage.head('media/test/one/small.webp'))?.contentType).toBe('image/webp');
    await storage.delete('media/test/one');
    await storage.delete('media/test/one/small.webp');
    expect(await storage.head('media/test/one')).toBeNull();
    expect(await storage.get('media/test/one', 1000)).toBeNull();
    // Deleting something that is not there is not an error (jobs may run twice).
    await storage.delete('media/test/never');
  });

  it('refuses a PUT whose content type differs from the signed one', async () => {
    const body = Buffer.from('<svg/>');
    const slot = await storage.presignPut('media/test/two', 'image/png', body.length, 900);
    const put = await fetch(slot.url, {
      method: 'PUT',
      headers: { ...slot.headers, 'Content-Type': 'image/svg+xml' },
      body,
    });
    expect(put.status).toBe(403);
    expect(await storage.head('media/test/two')).toBeNull();
  });
});
