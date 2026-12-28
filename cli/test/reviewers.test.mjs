import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

// `baton reviewers` run for real, in a repo whose branch touches only the React stack.
const cli = new URL('../baton.mjs', import.meta.url).pathname;
const pluginRoot = join(dirname(cli), '..');
const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};

function run(cwd, command, ...args) {
  const res = spawnSync(command, args, { cwd, env: gitEnv, encoding: 'utf8' });
  assert.equal(res.status, 0, `${command} ${args.join(' ')}: ${res.stderr}`);
  return res.stdout;
}

function frontendBranchRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'baton-reviewers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  run(dir, 'git', 'init', '-q', '-b', 'main');
  mkdirSync(join(dir, '.baton'));
  const config = { stacks: ['react', 'rust-tokio-postgres'], review: { scopeToDiff: true } };
  writeFileSync(join(dir, '.baton', 'config.json'), JSON.stringify(config));
  run(dir, 'git', 'add', '-A');
  run(dir, 'git', 'commit', '-q', '-m', 'base');
  run(dir, 'git', 'checkout', '-q', '-b', 'feature');
  mkdirSync(join(dir, 'apps/web/src'), { recursive: true });
  writeFileSync(join(dir, 'apps/web/src/a.tsx'), 'export const a = 1;\n');
  run(dir, 'git', 'add', '-A');
  run(dir, 'git', 'commit', '-q', '-m', 'frontend');
  return dir;
}

const brief = (name) => join(pluginRoot, 'reviewers', `${name}.md`);

test('baton reviewers --json: the reviewers of the touched stack with their focus, the others skipped', (t) => {
  const dir = frontendBranchRepo(t);
  const out = JSON.parse(run(dir, 'node', cli, 'reviewers', '--json'));
  const names = ['spec-compliance', 'code-quality', 'security', 'tests', 'silent-failures', 'react', 'typescript'];
  const focus = ['apps/web/src/a.tsx'];
  assert.deepEqual(out, {
    reviewers: names.map((name) => ({ name, brief: brief(name), focus })),
    skipped: ['rust', 'postgres'],
  });
  assert.deepEqual(Object.keys(out.reviewers[0]), ['name', 'brief', 'focus']);
});

test('baton reviewers --all --json skips nothing', (t) => {
  const dir = frontendBranchRepo(t);
  const out = JSON.parse(run(dir, 'node', cli, 'reviewers', '--all', '--json'));
  assert.deepEqual(out.skipped, []);
  assert.deepEqual(
    out.reviewers.map((r) => r.name),
    ['spec-compliance', 'code-quality', 'security', 'tests', 'silent-failures', 'react', 'typescript', 'rust', 'postgres'],
  );
});

test('baton reviewers prints one line per reviewer and the skipped line', (t) => {
  const dir = frontendBranchRepo(t);
  const lines = run(dir, 'node', cli, 'reviewers').trimEnd().split('\n');
  assert.equal(lines[0], `${'spec-compliance'.padEnd(16)} ${brief('spec-compliance')}`);
  assert.equal(lines.length, 8);
  assert.equal(lines[7], "(skipped, the diff provably doesn't touch their stack: rust, postgres; --all to include)");
});

test('every reviewer brief ends its report with the same Declined to judge block', () => {
  const dir = new URL('../../reviewers/', import.meta.url).pathname;
  const tails = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const text = readFileSync(join(dir, f), 'utf8');
      assert.match(text, /^## Declined to judge$/m, f);
      assert.match(text, /^Output only the following, in this order, ending with the `## Declined to judge` block\. First\nline:$/m, f);
      const start = text.lastIndexOf('\nLast, after the findings');
      assert.ok(start >= 0, f);
      return text.slice(start);
    });
  assert.ok(tails.length > 0);
  for (const tail of tails) assert.equal(tail, tails[0]);
});
