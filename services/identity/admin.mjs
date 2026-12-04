import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';

const identifier = /^[A-Za-z0-9_-]{1,128}$/;
const poolSubject = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function membershipChange(args, now = new Date().toISOString()) {
  const {values, positionals} = parseArgs({
    args, allowPositionals: true,
    options: {
      table: {type: 'string'}, sub: {type: 'string'}, org: {type: 'string'},
      role: {type: 'string'}, unit: {type: 'string', multiple: true, default: []},
    },
  });
  const [action] = positionals;
  if (positionals.length !== 1 || !['grant', 'revoke'].includes(action)) throw new Error('Especifica grant o revoke.');
  if (!values.table || !/^[A-Za-z0-9_.-]{3,255}$/.test(values.table) ||
      !values.sub || !poolSubject.test(values.sub) || !values.org || !identifier.test(values.org)) {
    throw new Error('Indica --table, --sub (UUID de Cognito) y --org válidos.');
  }
  const PK = {S: 'SUB#' + values.sub};
  const directory = {PK, SK: {S: 'DIRECTORY'}};
  const membership = {PK, SK: {S: 'ORG#' + values.org}};
  const TableName = values.table;
  const organization = {S: values.org};

  if (action === 'revoke') {
    if (values.role || values.unit.length) throw new Error('La revocación sólo requiere tabla, sujeto y organización.');
    return {TransactItems: [
      {Delete: {
        TableName, Key: directory,
        ConditionExpression: 'attribute_not_exists(PK) OR organizationId = :org',
        ExpressionAttributeValues: {':org': organization},
      }},
      {Update: {
        TableName, Key: membership,
        ConditionExpression: 'attribute_exists(PK)',
        UpdateExpression: 'SET #status = :revoked, changedAt = :now',
        ExpressionAttributeNames: {'#status': 'status'},
        ExpressionAttributeValues: {':revoked': {S: 'revoked'}, ':now': {S: now}},
      }},
    ]};
  }
  const units = [...new Set(values.unit)];
  if (!['operator','coordinator'].includes(values.role) || !units.every(unit => identifier.test(unit)) ||
      (values.role === 'operator' ? units.length === 0 : units.length > 0)) {
    throw new Error('Indica --role coordinator sin unidades, u operator con uno o más --unit.');
  }
  return {TransactItems: [
    {Put: {
      TableName, Item: {...directory, organizationId: organization},
      ConditionExpression: 'attribute_not_exists(PK) OR organizationId = :org',
      ExpressionAttributeValues: {':org': organization},
    }},
    {Put: {
      TableName,
      Item: {
        ...membership, role: {S: values.role}, status: {S: 'active'}, changedAt: {S: now},
        ...(units.length ? {unitIds: {SS: units}} : {}),
      },
    }},
  ]};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const command = membershipChange(process.argv.slice(2));
    const {DynamoDBClient, TransactWriteItemsCommand} = await import('@aws-sdk/client-dynamodb');
    await new DynamoDBClient({}).send(new TransactWriteItemsCommand(command));
    console.log('Cambio de membresía confirmado.');
  } catch (error) {
    console.error(error.name === 'TransactionCanceledException'
      ? 'Conflicto de membresía. Comprueba el sujeto y la organización activa antes de reintentar.'
      : error.message);
    process.exitCode = 1;
  }
}
