import assert from 'node:assert/strict';
import test from 'node:test';
import {authorizeOrder, requireCoordinator, resolveActor} from '../shared/identity.mjs';
import {findActiveMembership} from './memberships.mjs';

const event = {requestContext: {authorizer: {jwt: {claims: {sub: 'subject-1', token_use: 'access'}}}}};
const membership = {organizationId: 'org-1', unitIds: ['unit-1'], status: 'active', role: 'operator'};
const actor = {...membership, sub: 'subject-1'};

test('requires a verified Cognito access token before looking up memberships', async () => {
  const untrusted = {headers: {authorization: 'Bearer example'}, body: JSON.stringify(event)};
  for (const invalid of [undefined, untrusted, {requestContext: {authorizer: {jwt: {claims: {sub: actor.sub, token_use: 'id'}}}}}]) {
    await assert.rejects(resolveActor(invalid, () => assert.fail('queried without access token')), {statusCode: 401});
  }
});

test('resolves role, organization and units from a current membership regardless of browser inputs', async () => {
  const request = {...event, headers: {'x-organization-id': 'other'}, body: '{"role":"coordinator","organizationId":"other"}'};
  assert.deepEqual(await resolveActor(request, async sub => {
    assert.equal(sub, actor.sub);
    return membership;
  }), {organizationId: 'org-1', role: 'operator', unitIds: ['unit-1'], sub: actor.sub});
  for (const invalid of [null, {...membership, status: 'revoked'}, {...membership, role: 'owner'}, {...membership, organizationId: 'other#org'}]) {
    await assert.rejects(resolveActor(request, async () => invalid), {statusCode: 403});
  }
});

test('both roles are bounded by organization and only assigned units are accessible to operators', () => {
  const order = {organizationId: actor.organizationId, assignment: {unitId: 'unit-1'}};
  const coordinator = {...actor, role: 'coordinator'};
  requireCoordinator(coordinator);
  authorizeOrder(actor, order);
  authorizeOrder(coordinator, {...order, assignment: undefined});
  assert.throws(() => requireCoordinator(actor), {statusCode: 403});
  assert.throws(() => authorizeOrder(actor, {...order, assignment: {unitId: 'unit-2'}}), {statusCode: 403});
  for (const subject of [actor, coordinator]) {
    assert.throws(() => authorizeOrder(subject, {...order, organizationId: 'org-2'}), {statusCode: 403});
  }
});

test('strong membership lookup follows pages, including an empty filtered page, and rejects ambiguous tenants', async () => {
  const item = {
    PK: {S: 'SUB#subject-1'}, SK: {S: 'ORG#org-1'}, role: {S: 'operator'},
    status: {S: 'active'}, unitIds: {SS: ['unit-1']},
  };
  const next = {PK: item.PK, SK: {S: 'ORG#old'}};
  async function query(input) {
    assert.equal(input.ConsistentRead, true);
    assert.equal(input.ExpressionAttributeValues[':subject'].S, item.PK.S);
    assert.equal(input.TableName, 'members');
    if (!input.ExclusiveStartKey) return {Items: [], LastEvaluatedKey: next};
    assert.deepEqual(input.ExclusiveStartKey, next);
    return {Items: [item]};
  }
  assert.deepEqual(await findActiveMembership(actor.sub, 'members', query), membership);
  assert.equal(await findActiveMembership(actor.sub, 'members', async () => ({Items: [item, {...item, SK: {S: 'ORG#other'}}]})), null);
});
