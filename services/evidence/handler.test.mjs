import test from 'node:test';
import assert from 'node:assert/strict';
import { S3Client } from '@aws-sdk/client-s3';
import { evidenceHandler, evidenceStorage } from './handler.mjs';

test('S3 upload policy fixes bucket, exact key, content type and file length', async () => {
  const client = new S3Client({ region: 'us-east-1', credentials: { accessKeyId: 'local', secretAccessKey: 'synthetic' } });
  const storage = evidenceStorage('synthetic-evidence', client);
  const { fields } = await storage.upload('evidence/org/order/id', 'image/png', 150);
  const policy = JSON.parse(Buffer.from(fields.Policy, 'base64').toString());
  assert.ok(policy.conditions.some(c => c.key === 'evidence/org/order/id'));
  assert.ok(policy.conditions.some(c => c.bucket === 'synthetic-evidence'));
  assert.ok(policy.conditions.some(c => c[0] === 'eq' && c[1] === '$Content-Type' && c[2] === 'image/png'));
  assert.ok(policy.conditions.some(c => c[0] === 'content-length-range' && c[1] === 150 && c[2] === 150));
  assert.ok(Date.parse(policy.expiration) - Date.now() <= 300000);
  const url = new URL(await storage.read('evidence/org/order/id', 'version1'));
  assert.equal(url.searchParams.get('versionId'), 'version1');
  client.destroy();
});

test('confirmation verifies actual bytes and pins the inspected version', async () => {
  const intent = { objectKey: 'evidence/x/y/z', contentType: 'application/pdf', size: 512 };
  async function check({ length = 512, type = 'application/pdf', version = 'v1', bytes = '%PDF-' } = {}) {
    const client = { async send(command) {
      if (command.constructor.name === 'HeadObjectCommand') return { ContentLength: length, ContentType: type, VersionId: version };
      assert.equal(command.input.VersionId, 'v1');
      return { Body: { transformToByteArray: async () => Buffer.from(bytes) } };
    }};
    return evidenceStorage('synthetic-evidence', client).verify(intent);
  }
  assert.equal(await check(), 'v1');
  await assert.rejects(check({ length: 513 }), /INVALID_FILE/);
  await assert.rejects(check({ type: 'text/html' }), /INVALID_FILE/);
  await assert.rejects(check({ bytes: 'bad!!' }), /INVALID_FILE/);
  await assert.rejects(check({ version: 'null' }), /VERSIONING_REQUIRED/);
});

test('upload rejects invalid MIME, excessive length, and client-selected storage keys', async () => {
  const order = { id: 'order1', organizationId: 'org1', assignment: { unitId: 'a' }, status: 'in_progress' };
  const handler = evidenceHandler({ store: { get: async () => ({ order }) }, storage: {},
    authenticate: async () => ({ organizationId: 'org1', role: 'operator', sub: 'op', unitIds: ['a'] }) });
  for (const body of [{ contentType: 'text/html', size: 20 }, { contentType: 'image/png', size: 5242881 }, { contentType: 'image/png', size: 20, key: 'foreign' }]) {
    const result = await handler({ routeKey: 'POST /api/orders/{orderId}/evidence', pathParameters: { orderId: order.id }, body: JSON.stringify(body) });
    assert.equal(result.statusCode, 400);
  }
});
