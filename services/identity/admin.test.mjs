import test from 'node:test';
import assert from 'node:assert/strict';
import {membershipChange} from './admin.mjs';

const args = ['--table', 'synthetic', '--sub', '00000000-0000-4000-8000-000000000001', '--org', 'org-a'];

test('a grant commits the subject directory and organization membership together', () => {
  const {TransactItems} = membershipChange(['grant', ...args, '--role', 'operator', '--unit', 'truck-a', '--unit', 'truck-a']);
  const [directory, membership] = TransactItems.map(item => item.Put);
  assert.equal(directory.ConditionExpression, 'attribute_not_exists(PK) OR organizationId = :org');
  assert.deepEqual(directory.ExpressionAttributeValues[':org'], {S: 'org-a'});
  assert.deepEqual(directory.Item.PK, membership.Item.PK);
  assert.deepEqual(membership.Item.SK, {S: 'ORG#org-a'});
  assert.deepEqual(membership.Item.unitIds, {SS: ['truck-a']});
  assert.equal(membership.Item.status.S, 'active');
});

test('revocation can only release the directory for its own organization and cannot create a membership', () => {
  const {TransactItems} = membershipChange(['revoke', ...args]);
  assert.ok(TransactItems[0].Delete.ConditionExpression.includes('organizationId = :org'));
  assert.deepEqual(TransactItems[0].Delete.ExpressionAttributeValues[':org'], {S: 'org-a'});
  assert.deepEqual(TransactItems[1].Update.Key.SK, {S: 'ORG#org-a'});
  assert.equal(TransactItems[1].Update.ConditionExpression, 'attribute_exists(PK)');
});

test('invalid roles, missing operator units and malformed subject or unit identifiers are rejected before contacting AWS', () => {
  for (const flags of [['--role','admin'],['--role','operator'],['--role','operator','--unit','a#b'],
                       ['--role','coordinator','--unit','unit-a']]) {
    assert.throws(() => membershipChange(['grant', ...args, ...flags]));
  }
  assert.throws(() => membershipChange(['revoke', '--table', 'synthetic', '--sub', 'example@example.org', '--org', 'org-a']));
});
