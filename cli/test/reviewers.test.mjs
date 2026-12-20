import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import { reviewerFocus, reviewersFor, selectReviewers } from '../lib/reviewers.mjs';
import { deepMerge } from '../lib/util.mjs';

test('reviewersFor: spec compliance first, general reviewers always, stack reviewers deduplicated', () => {
  const none = reviewersFor(DEFAULT_CONFIG);
  assert.equal(none[0], 'spec-compliance');
  assert.ok(['code-quality', 'security', 'tests', 'silent-failures'].every((r) => none.includes(r)));
  const full = reviewersFor(deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'typescript', 'rust-tokio-postgres'] }));
  for (const r of ['react', 'typescript', 'types', 'rust', 'postgres']) assert.ok(full.includes(r), r);
  assert.equal(full.length, new Set(full).size);
});

test('reviewersFor: skips stack reviewers the diff does not touch, fails open on unknown files', () => {
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'typescript', 'rust-tokio-postgres', 'postgres'] });
  const frontOnly = reviewersFor(config, ['apps/web/src/OrgList.tsx', 'README.md']);
  assert.ok(frontOnly.includes('react') && frontOnly.includes('typescript'));
  assert.ok(!frontOnly.includes('rust') && !frontOnly.includes('postgres'));
  const backOnly = reviewersFor(config, ['crates/api/src/orgs.rs']);
  assert.ok(backOnly.includes('rust') && backOnly.includes('postgres') && !backOnly.includes('react'));
  const migration = reviewersFor(config, ['migrations/0004_events.sql']);
  assert.ok(migration.includes('postgres') && !migration.includes('rust'));
  const unknown = reviewersFor(config, ['infra/deploy.tf']);
  assert.deepEqual(unknown, reviewersFor(config));
  const docsOnly = reviewersFor(config, ['docs/specs/x.md']);
  assert.deepEqual(docsOnly, ['spec-compliance', 'code-quality', 'security', 'tests', 'silent-failures']);
});

test('reviewersFor: workflow files and SQL in code keep reviewers; reviewerFocus scopes files', async () => {
  const { reviewerFocus } = await import('../lib/reviewers.mjs');
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'typescript', 'rust-tokio-postgres', 'postgres'] });
  assert.deepEqual(reviewersFor(config, ['.baton/config.json', 'README.md']), reviewersFor(config));
  assert.deepEqual(reviewersFor(config, ['.github/workflows/ci.yml']), reviewersFor(config));
  const sqlInTs = reviewersFor(config, ['apps/web/src/report.ts'], '+ const q = `SELECT id, name FROM orgs WHERE nation_id = $1`');
  assert.ok(sqlInTs.includes('postgres') && !sqlInTs.includes('rust'));
  assert.ok(!reviewersFor(config, ['apps/web/src/a.ts'], '+ const total = items.length').includes('postgres'));
  const files = ['apps/web/src/a.tsx', 'crates/api/src/b.rs'];
  assert.deepEqual(reviewerFocus(config, 'react', files), ['apps/web/src/a.tsx']);
  assert.deepEqual(reviewerFocus(config, 'security', files), files);
});

test('selectReviewers: scopes to the diff, lists the skipped, and gives each reviewer its focus', () => {
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'typescript', 'rust-tokio-postgres'], review: { scopeToDiff: true } });
  const diff = { files: ['apps/web/src/a.tsx'], text: '' };
  const { selected, skipped } = selectReviewers(config, diff, { all: false });
  assert.deepEqual(
    selected.map((r) => r.name),
    reviewersFor(config, diff.files, diff.text),
  );
  assert.deepEqual(
    skipped,
    reviewersFor(config).filter((r) => !selected.some((s) => s.name === r)),
  );
  assert.ok(skipped.includes('rust') && skipped.includes('postgres'));
  for (const r of selected) assert.deepEqual(r.focus, reviewerFocus(config, r.name, diff.files));
});

test('selectReviewers: all runs every reviewer but keeps the focus', () => {
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'rust-tokio-postgres'], review: { scopeToDiff: true } });
  const diff = { files: ['apps/web/src/a.tsx'], text: '' };
  const { selected, skipped } = selectReviewers(config, diff, { all: true });
  assert.deepEqual(
    selected.map((r) => r.name),
    reviewersFor(config),
  );
  assert.deepEqual(skipped, []);
  assert.deepEqual(selected.find((r) => r.name === 'react').focus, ['apps/web/src/a.tsx']);
});

test('selectReviewers: without a diff nothing is skipped and there is no focus', () => {
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'rust-tokio-postgres'], review: { scopeToDiff: true } });
  const { selected, skipped } = selectReviewers(config, undefined, { all: false });
  assert.deepEqual(
    selected.map((r) => r.name),
    reviewersFor(config),
  );
  assert.deepEqual(skipped, []);
  assert.ok(selected.every((r) => r.focus === undefined));
});

test('selectReviewers: review.scopeToDiff false runs every reviewer', () => {
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['react', 'rust-tokio-postgres'], review: { scopeToDiff: false } });
  const { selected, skipped } = selectReviewers(config, { files: ['apps/web/src/a.tsx'], text: '' }, { all: false });
  assert.deepEqual(
    selected.map((r) => r.name),
    reviewersFor(config),
  );
  assert.deepEqual(skipped, []);
});
