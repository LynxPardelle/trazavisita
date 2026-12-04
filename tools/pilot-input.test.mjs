import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCredentials } from './pilot.mjs';

test('the synthetic pilot accepts only lower environments with their exact public host', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'trazavisita-input-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'synthetic.json');
  const synthetic = 'local-placeholder-'.repeat(7);
  const fixture = { unitId: 'qa_unit', coordinatorToken: synthetic, operatorToken: synthetic, otherOrganizationToken: synthetic };
  for (const [stage, host] of [
    ['production', 'trazavisita.lynxpardelle.com'],
    ['testing', 'trazavisita-dev.lynxpardelle.com'],
    ['testing', 'example.invalid']
  ]) {
    await writeFile(file, JSON.stringify({ ...fixture, stage, host }), { mode: 0o600 });
    await assert.rejects(loadCredentials(file), /host de development o testing/);
  }
  await writeFile(file, JSON.stringify({ ...fixture, stage: 'testing', host: 'trazavisita-testing.lynxpardelle.com' }));
  assert.equal((await loadCredentials(file)).stage, 'testing');
});
