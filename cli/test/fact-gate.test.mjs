import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify, questions } from '../../hooks/fact-gate.mjs';

test('fact gate: classifies targets and always asks for the user instruction', () => {
  assert.equal(classify('skills/spec/SKILL.md'), 'instruction');
  assert.equal(classify('apps/web/src/org.test.tsx'), 'test');
  assert.equal(classify('crates/api/tests/orgs.rs'), 'test');
  assert.equal(classify('migrations/0003_orgs.sql'), 'migration');
  assert.equal(classify('.env.local'), 'config');
  assert.equal(classify('docs/specs/x.md'), 'prose');
  assert.equal(classify('crates/api/src/orgs.rs'), 'code');
  for (const kind of ['code', 'test', 'migration', 'config', 'prose', 'instruction']) {
    assert.match(questions(kind, false, 'f').at(-1), /verbatim/);
  }
});
