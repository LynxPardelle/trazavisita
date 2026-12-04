import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {
  CreateTableCommand, DeleteTableCommand, DynamoDBClient, TransactWriteItemsCommand,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb';
import {membershipChange} from './admin.mjs';
import {handler} from './handler.mjs';

test('DynamoDB Local grants, changes, isolates and revokes a subject through the session handler', async t => {
  const port = Number(process.env.DYNAMODB_LOCAL_PORT ?? '8000');
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
  process.env.AWS_ENDPOINT_URL_DYNAMODB = 'http://127.0.0.1:' + port;
  process.env.AWS_ACCESS_KEY_ID = 'synthetic';
  process.env.AWS_SECRET_ACCESS_KEY = 'synthetic';
  delete process.env.AWS_SESSION_TOKEN;
  process.env.AWS_REGION = 'us-east-1';
  const client = new DynamoDBClient({maxAttempts: 1});
  const table = 'identity-test-' + randomUUID();
  process.env.MEMBERSHIPS_TABLE = table;
  try {
    await client.send(new CreateTableCommand({
      TableName: table, BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [{AttributeName: 'PK', KeyType: 'HASH'}, {AttributeName: 'SK', KeyType: 'RANGE'}],
      AttributeDefinitions: [{AttributeName: 'PK', AttributeType: 'S'}, {AttributeName: 'SK', AttributeType: 'S'}],
    }));
  } catch (error) {
    client.destroy();
    throw error;
  }
  t.after(async () => {
    try { await client.send(new DeleteTableCommand({TableName: table})); }
    finally { client.destroy(); }
  });
  await waitUntilTableExists({client, maxWaitTime: 25, minDelay: 1}, {TableName: table});
  const sub = randomUUID();
  const event = {requestContext: {authorizer: {jwt: {claims: {sub, token_use: 'access'}}}}};
  function change(action, org, ...role) {
    const request = membershipChange([action, '--sub', sub, '--org', org, '--table', table, ...role]);
    return client.send(new TransactWriteItemsCommand(request));
  }

  assert.equal((await handler(event)).statusCode, 403);
  const [a, b] = await Promise.allSettled([
    change('grant', 'alpha', '--role', 'coordinator'),
    change('grant', 'bravo', '--role', 'coordinator'),
  ]);
  const accepted = [a, b].filter(r => r.status === 'fulfilled');
  assert.equal(accepted.length, 1);
  const winner = a.status === 'fulfilled' ? 'alpha' : 'bravo';
  const other = winner === 'alpha' ? 'bravo' : 'alpha';
  const session = JSON.parse((await handler(event)).body);
  assert.equal(session.organizationId, winner);
  assert.equal(session.role, 'coordinator');
  await assert.rejects(change('revoke', other), {name: 'TransactionCanceledException'});
  await change('grant', winner, '--role', 'operator', '--unit', 'unit-a');
  assert.deepEqual(JSON.parse((await handler(event)).body).unitIds, ['unit-a']);
  await change('revoke', winner);
  assert.equal((await handler(event)).statusCode, 403);
  await change('grant', other, '--role', 'coordinator');
  assert.equal(JSON.parse((await handler(event)).body).organizationId, other);
});
