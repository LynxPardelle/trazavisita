// Each key pair identifies one organization and one subject from this environment's pool.
// Strong reads make a revoked membership effective on the next request.
export async function findActiveMembership(sub, table, query) {
  let cursor;
  let active;
  do {
    const page = await query({
      TableName: table,
      ConsistentRead: true,
      KeyConditionExpression: 'PK = :subject AND begins_with(SK, :org)',
      FilterExpression: '#status = :active',
      ExpressionAttributeNames: {'#status': 'status'},
      ExpressionAttributeValues: {
        ':subject': {S: 'SUB#' + sub}, ':org': {S: 'ORG#'}, ':active': {S: 'active'},
      },
      ...(cursor ? {ExclusiveStartKey: cursor} : {}),
    });
    for (const item of page.Items ?? []) {
      if (active || item.PK?.S !== 'SUB#' + sub || !item.SK?.S?.startsWith('ORG#')) return null;
      active = {
        organizationId: item.SK.S.slice(4),
        role: item.role?.S,
        status: item.status?.S,
        unitIds: item.unitIds === undefined ? [] : item.unitIds.SS,
      };
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return active ?? null;
}

let client;
export async function loadActiveMembership(sub) {
  const {DynamoDBClient, QueryCommand} = await import('@aws-sdk/client-dynamodb');
  client ??= new DynamoDBClient({});
  return findActiveMembership(sub, process.env.MEMBERSHIPS_TABLE,
    input => client.send(new QueryCommand(input)));
}
