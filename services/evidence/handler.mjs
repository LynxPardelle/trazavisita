import { randomUUID } from 'node:crypto';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveActor } from '../shared/identity.mjs';
import { dynamoStore, evidenceKey, orderKey, sameVersion, validateId, visibleOrder } from '../shared/operation-store.mjs';
import { fail, jsonResponse, parseBody } from '../shared/http.mjs';

const allowedTypes = new Map([
  ['image/jpeg', Buffer.from([255, 216, 255])],
  ['image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])],
  ['application/pdf', Buffer.from('%PDF-')]
]);
const expires = 300;

export function evidenceStorage(bucket = process.env.EVIDENCE_BUCKET, client = new S3Client({})) {
  if (!bucket) throw new Error('EVIDENCE_BUCKET missing');
  return {
    upload(key, contentType, size) {
      return createPresignedPost(client, {
        Bucket: bucket, Key: key, Expires: expires, Fields: { 'Content-Type': contentType },
        Conditions: [['content-length-range', size, size], ['eq', '$Content-Type', contentType]]
      });
    },
    async verify(intent) {
      const object = { Bucket: bucket, Key: intent.objectKey };
      let head;
      try { head = await client.send(new HeadObjectCommand(object)); }
      catch (err) {
        if ([403, 404].includes(err.$metadata?.httpStatusCode)) fail('EVIDENCE_NOT_UPLOADED', 409);
        throw err;
      }
      if (!head.VersionId || head.VersionId === 'null') fail('VERSIONING_REQUIRED', 503);
      if (head.ContentLength !== intent.size || head.ContentType !== intent.contentType) fail('INVALID_FILE', 400);
      const expected = allowedTypes.get(intent.contentType);
      const data = await client.send(new GetObjectCommand({ ...object, VersionId: head.VersionId, Range: 'bytes=0-' + (expected.length - 1) }));
      const prefix = Buffer.from(await data.Body.transformToByteArray());
      if (!prefix.equals(expected)) fail('INVALID_FILE', 400);
      return head.VersionId;
    },
    read(key, version) {
      return getSignedUrl(client, new GetObjectCommand({
        Bucket: bucket, Key: key, VersionId: version, ResponseContentDisposition: 'attachment', ResponseContentType: 'application/octet-stream'
      }), { expiresIn: expires });
    }
  };
}

export function evidenceHandler({ store, storage, authenticate = resolveActor, newId = randomUUID }) {
  return event => jsonResponse(async () => {
    const actor = await authenticate(event);
    const org = actor.organizationId;
    const id = validateId(event.pathParameters?.orderId);
    const order = await visibleOrder(store, actor, id);
    const guard = { ConditionCheck: { Key: orderKey(org, id), ...sameVersion, ExpressionAttributeValues: { ':version': order.version } } };
    const writeIntent = async (item, policy) => {
      try { await store.write([guard, { Put: { Item: item, ...policy } }]); }
      catch (err) {
        if (err.name === 'TransactionCanceledException') fail('WRITE_CONFLICT', 409);
        throw err;
      }
    };
    if (event.routeKey === 'POST /api/orders/{orderId}/evidence') {
      if (order.status !== 'in_progress') fail('INVALID_TRANSITION', 409);
      const body = parseBody(event);
      if (Object.keys(body).some(k => !['contentType', 'size'].includes(k)) || !allowedTypes.has(body.contentType) ||
          !Number.isSafeInteger(body.size) || body.size < allowedTypes.get(body.contentType).length || body.size > 5 * 1024 * 1024) fail('INVALID_FILE', 400);
      const evidenceId = newId();
      const item = { ...evidenceKey(org, id, evidenceId), state: 'pending', uploader: actor.sub,
        objectKey: ['evidence', Buffer.from(org).toString('base64url'), id, evidenceId].join('/'), contentType: body.contentType, size: body.size };
      const upload = await storage.upload(item.objectKey, item.contentType, item.size);
      await writeIntent(item, { ConditionExpression: 'attribute_not_exists(PK)' });
      return { evidenceId, url: upload.url, fields: upload.fields };
    }
    const evidenceId = validateId(event.pathParameters?.evidenceId);
    const item = await store.get(evidenceKey(org, id, evidenceId));
    if (!item) fail('FORBIDDEN', 403);
    if (event.routeKey === 'GET /api/orders/{orderId}/evidence/{evidenceId}') {
      if (item.state !== 'confirmed') fail('EVIDENCE_NOT_CONFIRMED', 409);
      return { url: await storage.read(item.objectKey, item.objectVersion) };
    }
    if (event.routeKey !== 'POST /api/orders/{orderId}/evidence/{evidenceId}/confirm') fail('NOT_FOUND', 404);
    if (item.uploader !== actor.sub) fail('FORBIDDEN', 403);
    if (item.state === 'confirmed') return { evidenceId };
    if (order.status !== 'in_progress') fail('INVALID_TRANSITION', 409);
    const objectVersion = await storage.verify(item);
    await writeIntent({ ...item, state: 'confirmed', objectVersion }, {
      ConditionExpression: '#state = :pending', ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':pending': 'pending' }
    });
    return { evidenceId };
  });
}

let runtime;
export const handler = event => (runtime ??= evidenceHandler({ store: dynamoStore(), storage: evidenceStorage() }))(event);
