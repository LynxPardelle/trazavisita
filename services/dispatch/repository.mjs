import { createHash, randomUUID } from 'node:crypto';
import { assignOrder, transitionOrder } from '../domain/order.mjs';
import { authorizeOrder, requireCoordinator } from '../shared/identity.mjs';
import { fail } from '../shared/http.mjs';
import { segment, organization, orderKey, orderPartition, unitPartition, unique, sameVersion, evidenceKey, validateId, visibleOrder } from '../shared/operation-store.mjs';

const persisted = (record, hash) => {
  if (record && record.hash !== hash) fail('IDEMPOTENCY_CONFLICT', 409);
  return record?.result;
};

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('INVALID_REQUEST', 400);
  return value.trim();
}

function bodyFields(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !keys.includes(k))) fail('INVALID_REQUEST', 400);
}

function normalized(action, body) {
  if (action === 'create') {
    bodyFields(body, ['client', 'service', 'address']);
    return { client: text(body.client, 160), service: text(body.service, 240), address: text(body.address, 400) };
  }
  if (action === 'assign') {
    bodyFields(body, ['expectedVersion', 'unitId', 'startsAt', 'endsAt']);
    if (typeof body.startsAt !== 'string' || typeof body.endsAt !== 'string') fail('INVALID_SCHEDULE', 400);
    if (typeof body.unitId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.unitId)) fail('INVALID_ASSIGNMENT', 400);
    return { expectedVersion: body.expectedVersion, unitId: body.unitId, startsAt: body.startsAt, endsAt: body.endsAt };
  }
  bodyFields(body, ['expectedVersion', 'to', 'evidenceId']);
  if (!['in_progress', 'completed', 'cancelled'].includes(body.to)) fail('INVALID_TRANSITION', 400);
  if (body.to !== 'completed' && body.evidenceId !== undefined) fail('INVALID_REQUEST', 400);
  return { expectedVersion: body.expectedVersion, to: body.to, ...(body.evidenceId !== undefined && { evidenceId: validateId(body.evidenceId) }) };
}

function slots(org, assignment) {
  const keys = [];
  for (let time = Date.parse(assignment.startsAt); time < Date.parse(assignment.endsAt); time += 900000) {
    keys.push({ PK: unitPartition(org, assignment.unitId), SK: 'SLOT#' + time });
  }
  return keys;
}

function pageCursor(value) {
  if (!value) return { index: 0 };
  try {
    if (typeof value !== 'string' || value.length > 512) throw Error();
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (!Number.isSafeInteger(parsed.index) || parsed.index < 0 || (parsed.after !== undefined && !/^ORDER#[a-zA-Z0-9_.:-]{1,128}$/.test(parsed.after))) throw Error();
    return parsed;
  } catch { fail('INVALID_REQUEST', 400); }
}
const cursor = (index, after) => Buffer.from(JSON.stringify({ index, after })).toString('base64url');

export function orderRepository(store, { newId = randomUUID, now = () => new Date().toISOString() } = {}) {
  return {
    async list(actor, token) {
      const { index, after } = pageCursor(token);
      const partitions = actor.role === 'coordinator' ? [organization(actor.organizationId)] :
        [...new Set(actor.unitIds)].sort().map(unit => unitPartition(actor.organizationId, unit));
      if (index >= partitions.length) return { orders: [] };
      const page = await store.page(partitions[index], 'ORDER#', after);
      const orders = (page.Items ?? []).map(item => item.order);
      orders.forEach(order => authorizeOrder(actor, order));
      const nextCursor = page.LastEvaluatedKey ? cursor(index, page.LastEvaluatedKey.SK) :
        index + 1 < partitions.length ? cursor(index + 1) : undefined;
      return { orders, ...(nextCursor && { nextCursor }) };
    },
    async history(actor, id) {
      await visibleOrder(store, actor, id);
      // This state machine has at most four versions.
      const page = await store.page(orderPartition(actor.organizationId, id), 'EVENT#');
      return { events: (page.Items ?? []).map(item => item.event) };
    },
    async command(actor, action, id, rawBody, token) {
      validateId(token);
      if (!['create', 'assign', 'transition'].includes(action)) fail('INVALID_REQUEST', 400);
      const body = normalized(action, rawBody);
      const org = actor.organizationId;
      if (action !== 'transition' || body.to === 'cancelled') requireCoordinator(actor);
      const prior = action === 'create' ? null : await visibleOrder(store, actor, id);
      const tokenKey = { PK: organization(org) + '#ACTOR#' + segment(actor.sub), SK: 'COMMAND#' + token };
      const hash = createHash('sha256').update(JSON.stringify([action, id ?? null, body])).digest('hex');
      const replay = persisted(await store.get(tokenKey), hash);
      if (replay) return replay;
      const at = now();
      const next = action === 'create' ?
        { id: newId(), organizationId: org, ...body, status: 'requested', version: 1, assignment: null, createdAt: at } :
        action === 'assign' ? assignOrder(prior, { ...body, organizationId: org }) : transitionOrder(prior, { ...body, organizationId: org });
      const key = orderKey(org, next.id);
      const actions = [
        { Put: { Item: { ...tokenKey, hash, result: next }, ConditionExpression: unique } },
        { Put: { Item: { ...key, order: next }, ...(prior ? { ...sameVersion, ExpressionAttributeValues: { ':version': prior.version } } : { ConditionExpression: unique }) } },
        { Put: { Item: { PK: orderPartition(org, next.id), SK: 'EVENT#' + String(next.version).padStart(12, '0'),
          event: { type: { create: 'created', assign: 'assigned', transition: 'transitioned' }[action], at, actor: actor.sub, version: next.version, status: next.status, ...(next.evidenceId && { evidenceId: next.evidenceId }) } }, ConditionExpression: unique } }
      ];
      if (next.assignment) actions.push({ Put: { Item: { PK: unitPartition(org, next.assignment.unitId), SK: key.SK, order: next } } });
      const firstSlot = actions.length;
      if (action === 'assign') {
        for (const slot of slots(org, next.assignment)) actions.push({ Put: { Item: { ...slot, orderId: next.id }, ConditionExpression: unique } });
      } else if (next.status === 'cancelled' && prior.assignment) {
        for (const slot of slots(org, prior.assignment)) actions.push({ Delete: { Key: slot, ConditionExpression: 'orderId = :id', ExpressionAttributeValues: { ':id': next.id } } });
      } else if (next.status === 'completed') {
        actions.push({ ConditionCheck: { Key: evidenceKey(org, next.id, next.evidenceId), ConditionExpression: '#state = :confirmed', ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':confirmed': 'confirmed' } } });
      }
      try {
        await store.write(actions);
      } catch (err) {
        if (err.name !== 'TransactionCanceledException') throw err;
        const result = persisted(await store.get(tokenKey), hash);
        if (result) return result;
        const reasons = err.CancellationReasons ?? [];
        if (reasons[1]?.Code === 'ConditionalCheckFailed') fail('VERSION_CONFLICT', 409);
        if (reasons.slice(firstSlot).some(r => r.Code === 'ConditionalCheckFailed')) {
          if (next.status === 'completed') fail('FORBIDDEN', 403);
          if (action === 'assign') fail('UNIT_BUSY', 409);
        }
        fail('WRITE_CONFLICT', 409);
      }
      return next;
    }
  };
}
