import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { authorizeOrder } from './identity.mjs';
import { fail } from './http.mjs';

export const segment = (value) => Buffer.from(value).toString('base64url');
export const organization = (org) => 'ORG#' + segment(org);
export const orderKey = (org, id) => ({ PK: organization(org), SK: 'ORDER#' + id });
export const orderPartition = (org, id) => organization(org) + '#ORDER#' + id;
export const evidenceKey = (org, id, evidenceId) => ({ PK: orderPartition(org, id), SK: 'EVIDENCE#' + evidenceId });
export const unitPartition = (org, unit) => organization(org) + '#UNIT#' + segment(unit);
export const unique = 'attribute_not_exists(PK)';
export const sameVersion = { ConditionExpression: '#order.#version = :version', ExpressionAttributeNames: { '#order': 'order', '#version': 'version' } };
export function validateId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) fail('INVALID_REQUEST', 400);
  return id;
}

export function dynamoStore(table = process.env.OPERATIONS_TABLE, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))) {
  if (!table) throw new Error('OPERATIONS_TABLE missing');
  return {
    async get(key) {
      return (await client.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;
    },
    async page(pk, prefix, after) {
      return client.send(new QueryCommand({
        TableName: table, ConsistentRead: true, Limit: 40,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': pk, ':prefix': prefix },
        ...(after && { ExclusiveStartKey: { PK: pk, SK: after } })
      }));
    },
    async write(actions) {
      const TransactItems = actions.map(action => {
        const [verb, params] = Object.entries(action)[0];
        return { [verb]: { TableName: table, ...params } };
      });
      // DynamoDB can cancel an entire transaction on contention even on different slots.
      for (let attempt = 0; ; attempt++) {
        try {
          return await client.send(new TransactWriteCommand({ TransactItems }));
        } catch (err) {
          if (err.name !== 'TransactionCanceledException' || !err.CancellationReasons?.some(r => r.Code === 'TransactionConflict') || attempt >= 4) throw err;
          await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt + Math.random() * 30));
        }
      }
    }
  };
}

export async function visibleOrder(store, actor, id) {
  const record = await store.get(orderKey(actor.organizationId, validateId(id)));
  // Missing and inaccessible IDs return the same response.
  if (!record?.order) fail('FORBIDDEN', 403);
  authorizeOrder(actor, record.order);
  return record.order;
}
