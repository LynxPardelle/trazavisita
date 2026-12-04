import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient, waitUntilTableExists } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { dispatchHandler } from './handler.mjs';
import { dynamoStore } from '../shared/operation-store.mjs';
import { orderRepository } from './repository.mjs';
import { evidenceHandler } from '../evidence/handler.mjs';

const coordinator = { sub: 'dispatch1', role: 'coordinator', organizationId: 'org1', unitIds: [] };
const details = { client: 'Cliente sintético', address: 'Dirección sintética', service: 'Instalación' };
const slot = { expectedVersion: 1, unitId: 'unitA', startsAt: '2026-12-10T14:00:00Z', endsAt: '2026-12-10T22:00:00Z' };

test('dispatch rejects an unverified request before touching persistence', async () => {
  const handler = dispatchHandler({ repository: {} });
  const result = await handler({ routeKey: 'GET /api/orders', headers: { authorization: 'unverified' } });
  assert.equal(result.statusCode, 401);
});

test('authority and file parameters in order commands are rejected', async () => {
  const repository = orderRepository({});
  await assert.rejects(repository.command(coordinator, 'create', undefined, { ...details, organizationId: 'other' }, 'key1'), /INVALID_REQUEST/);
  await assert.rejects(repository.command(coordinator, 'transition', 'order1', { expectedVersion: 1, to: 'completed', key: 'arbitrary' }, 'key2'), /INVALID_REQUEST/);
});

test('atomic scheduling, retries, scoped history and evidence using DynamoDB Local', { skip: !process.env.FIELD_DYNAMODB_TEST_PORT }, async () => {
  const port = Number(process.env.FIELD_DYNAMODB_TEST_PORT);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
  const client = new DynamoDBClient({ region: 'us-east-1', endpoint: 'http://127.0.0.1:' + port, credentials: { accessKeyId: 'local', secretAccessKey: 'synthetic' } });
  const table = 'FieldTest' + randomUUID().replaceAll('-', '');
  await client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', KeySchema: [
    { AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }
  ], AttributeDefinitions: [{ AttributeName: 'PK', AttributeType: 'S' }, { AttributeName: 'SK', AttributeType: 'S' }] }));
  try {
    await waitUntilTableExists({ client, maxWaitTime: 20, minDelay: 1 }, { TableName: table });
    const store = dynamoStore(table, DynamoDBDocumentClient.from(client));
    const repo = orderRepository(store);
    const create = token => repo.command(coordinator, 'create', undefined, details, token);
    const [a, aAgain, b] = await Promise.all([create('create-a'), create('create-a'), create('create-b')]);
    assert.deepEqual(aAgain, a);
    assert.equal((await repo.list(coordinator)).orders.length, 2);
    await assert.rejects(repo.command(coordinator, 'create', undefined, { ...details, service: 'other' }, 'create-a'), /IDEMPOTENCY_CONFLICT/);

    const assign = (id, token, data = slot) => repo.command(coordinator, 'assign', id, data, token);
    await assert.rejects(assign(a.id, 'off-grid', { ...slot, startsAt: '2026-12-10T14:01:00Z' }), /INVALID_SCHEDULE/);
    await assert.rejects(assign(a.id, 'too-long', { ...slot, endsAt: '2026-12-10T22:15:00Z' }), /INVALID_SCHEDULE/);
    const attempts = await Promise.allSettled([assign(a.id, 'slot-a'), assign(b.id, 'slot-b')]);
    const success = attempts.filter(r => r.status === 'fulfilled');
    assert.equal(success.length, 1);
    assert.equal(attempts.find(r => r.status === 'rejected').reason.message, 'UNIT_BUSY');
    const winner = success[0].value;
    const otherId = a.id === winner.id ? b.id : a.id;
    assert.deepEqual(await assign(winner.id, a.id === winner.id ? 'slot-a' : 'slot-b'), winner);
    const operator = { ...coordinator, role: 'operator', sub: 'op1', unitIds: ['unitA'] };
    const transition = (actor, id, body, token) => repo.command(actor, 'transition', id, body, token);
    await assert.rejects(transition(operator, winner.id, { to: 'in_progress', expectedVersion: 1 }, 'stale'), /VERSION_CONFLICT/);
    await assert.rejects(transition(operator, otherId, { to: 'in_progress', expectedVersion: 1 }, 'unassigned'), /FORBIDDEN/);
    assert.deepEqual((await repo.list(operator)).orders.map(o => o.id), [winner.id]);
    const stranger = { ...coordinator, organizationId: 'org2' };
    assert.deepEqual((await repo.list(stranger)).orders, []);
    await assert.rejects(repo.history(stranger, winner.id), /FORBIDDEN/);

    await transition(operator, winner.id, { to: 'in_progress', expectedVersion: 2 }, 'start');
    const storage = { upload: async () => ({ url: 'https://synthetic.invalid', fields: {} }), verify: async () => 'v1', read: async (key, version) => version };
    const evidence = (actor, routeKey, id, evidenceId, body) => evidenceHandler({ store, storage, authenticate: async () => actor })({
      routeKey, pathParameters: { orderId: id, evidenceId }, body: JSON.stringify(body)
    });
    const post = 'POST /api/orders/{orderId}/evidence';
    const get = 'GET /api/orders/{orderId}/evidence/{evidenceId}';
    const file = { size: 16, contentType: 'image/png' };
    assert.equal((await evidence(stranger, post, winner.id, undefined, file)).statusCode, 403);
    const uploaded = await evidence(operator, post, winner.id, undefined, file);
    assert.equal(uploaded.statusCode, 200);
    const { evidenceId } = JSON.parse(uploaded.body);
    assert.equal((await evidence(coordinator, get, otherId, evidenceId)).statusCode, 403);
    const close = { to: 'completed', expectedVersion: 3, evidenceId };
    await assert.rejects(transition(operator, winner.id, close, 'close'), /FORBIDDEN/);
    const confirmed = await evidence(operator, post + '/{evidenceId}/confirm', winner.id, evidenceId, {});
    assert.equal(confirmed.statusCode, 200);
    const completed = await transition(operator, winner.id, close, 'close');
    assert.equal(completed.evidenceId, evidenceId);
    assert.equal(JSON.parse((await evidence(operator, get, winner.id, evidenceId)).body).url, 'v1');
    assert.deepEqual((await repo.history(operator, winner.id)).events.map(e => e.status), ['requested', 'assigned', 'in_progress', 'completed']);

    const later = { ...slot, startsAt: '2026-12-11T14:00:00Z', endsAt: '2026-12-11T15:00:00Z' };
    await assign(otherId, 'later', later);
    await transition(coordinator, otherId, { expectedVersion: 2, to: 'cancelled' }, 'cancel');
    assert.equal((await assign((await create('create-c')).id, 'freed', later)).status, 'assigned');
  } finally {
    await client.send(new DeleteTableCommand({ TableName: table }));
    client.destroy();
  }
});
