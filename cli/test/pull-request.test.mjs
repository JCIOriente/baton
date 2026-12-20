import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import { donePreflight, prBody } from '../lib/pull-request.mjs';
import { overrideFindings } from '../lib/release.mjs';

const BEGIN = 'BEGIN_COMMIT_OVERRIDE';
const END = 'END_COMMIT_OVERRIDE';

/** A RunResult as runStage returns it, for prBody. */
const runResult = (over = {}) => ({ ok: true, stage: 'local', narrowed: false, results: [], notInStage: [], skipped: [], ...over });
const passed = (name, run) => ({ name, run, gates: [], blocking: true, status: 'passed', code: 0 });

test('prBody writes all four lines', () => {
  const res = runResult({
    results: [
      passed('secrets', 'make secrets'),
      { name: 'api-break', run: 'just api-check', gates: ['publish'], blocking: false, reason: 'needs a published baseline first', status: 'failed', code: 1 },
      passed('tests', 'make test'),
    ],
    notInStage: [
      { name: 'e2e', run: 'just e2e-smoke', stages: ['ci'] },
      { name: 'fmt', run: 'make fmt', stages: ['commit'] },
    ],
    skipped: [{ gate: 'unused-deps', reason: 'one devDependency (Biome), used by the lint step' }],
  });
  assert.equal(
    prBody(42, 'Adds org list.\n', res),
    [
      'Closes #42',
      '',
      'Adds org list.',
      '',
      'Validated (local): secrets (`make secrets`), tests (`make test`)',
      'Advisory failed: api-break (`just api-check`): needs a published baseline first',
      'CI only: e2e (`just e2e-smoke`)',
      'Skipped gates: unused-deps: one devDependency (Biome), used by the lint step',
      '',
    ].join('\n'),
  );
});

test('prBody omits empty lines', () => {
  assert.equal(prBody(7, '', runResult({ results: [passed('ci', 'make ci')] })), 'Closes #7\n\nValidated (local): ci (`make ci`)\n');
  assert.equal(prBody(7, '', runResult({ skipped: [{ gate: 'audit', reason: 'no deps' }] })), 'Closes #7\n\nSkipped gates: audit: no deps\n');
  assert.equal(prBody(7, '', runResult()), 'Closes #7\n\nValidated: (no validation configured)\n');
  const commitOnly = runResult({ notInStage: [{ name: 'fmt', run: 'make fmt', stages: ['commit'] }] });
  assert.equal(prBody(7, '', commitOnly), 'Closes #7\n\nValidated (local): (no steps in this stage)\n');
  assert.equal(prBody(7, '', null), 'Closes #7\n\nValidated: (no validation configured)\n');
});

test('prBody with all four lines has no override findings', () => {
  const res = runResult({
    results: [passed('lint', 'make lint'), { name: 'api', run: 'x', gates: [], blocking: false, reason: 'slow', status: 'failed', code: 1 }],
    notInStage: [{ name: 'e2e', run: 'y', stages: ['ci'] }],
    skipped: [{ gate: 'audit', reason: 'no deps' }],
  });
  const body = prBody(1, `${BEGIN}\nfeat: x\n${END}\n`, res);
  assert.equal(body.split('\n').filter((l) => /^(Validated|Advisory failed|CI only|Skipped gates)/.test(l)).length, 4);
  assert.deepEqual(overrideFindings(body), []);
});

test('prBody with an override marker in a skip reason is flagged by overrideFindings', async (t) => {
  const body = prBody(1, '', runResult({ results: [passed('lint', 'make lint')], skipped: [{ gate: 'audit', reason: `see ${END}` }] }));
  assert.equal(overrideFindings(body).length, 1);
  assert.match(overrideFindings(body)[0], /in a line of text/);

  // `baton done` checks the final body, skip lines included. No remote: a run past the check fails at push.
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GH_TOKEN: '' };
  const sh = (root, ...args) =>
    assert.equal(spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, env }).status, 0);
  const root = mkdtempSync(join(tmpdir(), 'baton-done-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  sh(root, 'init', '-q', '-b', 'main');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify({ release: { enabled: true }, gates: { skip: { audit: `see ${END}` } } }));
  sh(root, 'add', '-A');
  sh(root, 'commit', '-qm', 'init');
  sh(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  sh(root, 'checkout', '-qb', `${DEFAULT_CONFIG.git.branchPrefix}/1-x`);
  sh(root, 'commit', '-q', '--allow-empty', '-m', 'x');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'done', '--draft'], { cwd: root, env, encoding: 'utf8' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /The PR body would drop changelog entries/);
});

test('reviewState: review must match HEAD exactly', async () => {
  const { reviewState } = await import('../lib/pull-request.mjs');
  const head = 'abcdef1234567890abcdef1234567890abcdef12';
  assert.ok(reviewState('## Reviews\nReviewed-at: abcdef1234\n', head).ok);
  assert.ok(reviewState(`Reviewed-at: ${head}`, head).ok);
  assert.match(reviewState('Reviewed-at: 1111111', head).reason, /commits were added after the review/);
  assert.match(reviewState('## Reviews\nnone', head).reason, /no `Reviewed-at/);
  assert.ok(!reviewState('Reviewed-at: <full sha>', head).ok);
});

// donePreflight reads the base branch through git in the current directory.
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (root, ...args) =>
  assert.equal(spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, env: GIT_ENV }).status, 0);

/** A repo on a task branch one commit past `main`, which holds `.baton/config.json` with `baseConfig`; `change` is the branch's file. */
function taskRepo(t, { baseConfig = {}, change = 'src.txt', branch = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-preflight-'));
  const cwd = process.cwd();
  t.after(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });
  git(root, 'init', '-q', '-b', branch ? 'main' : 'trunk');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify(baseConfig));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  git(root, 'checkout', '-qb', 'task');
  writeFileSync(join(root, change), 'x\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'change');
  process.chdir(root);
  return root;
}

const preflightConfig = (requireReview = false) => ({
  ...DEFAULT_CONFIG,
  git: { ...DEFAULT_CONFIG.git, baseBranch: 'main' },
  workflow: { ...DEFAULT_CONFIG.workflow, requireReview },
});
const preflight = (root, over = {}) => donePreflight({ config: preflightConfig(), top: root, n: 1, body: '', draft: false, skipReview: undefined, ...over });

test('done_preflight_refuses_changelog_edit_when_release_enabled', (t) => {
  const root = taskRepo(t, { baseConfig: { release: { enabled: true } }, change: 'CHANGELOG.md' });
  assert.throws(
    () => preflight(root),
    (err) => err.message === 'CHANGELOG.md is generated at release. Revert it; the PR title is the changelog entry.',
  );
});

test('done_preflight_allows_changelog_edit_when_the_base_has_releases_off', (t) => {
  const root = taskRepo(t, { change: 'CHANGELOG.md' });
  assert.deepEqual(preflight(root), { body: '', releaseEnabled: false, warnings: [] });
});

test('done_preflight_requires_reviewed_at_head', (t) => {
  const root = taskRepo(t);
  const config = preflightConfig(true);
  assert.throws(
    () => preflight(root, { config }),
    (err) => err.message === 'Not reviewed: no `Reviewed-at: <sha>` line in the PR body' && /baton:review on the current HEAD/.test(err.hint),
  );
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  assert.equal(preflight(root, { config, body: `Reviewed-at: ${head}\n` }).body, `Reviewed-at: ${head}\n`);
  assert.equal(preflight(root, { config, draft: true }).body, '');
});

test('done_preflight_appends_skip_review_reason', (t) => {
  const root = taskRepo(t);
  const res = preflight(root, { config: preflightConfig(true), body: 'Adds x.\n', skipReview: 'docs only' });
  assert.equal(res.body, 'Adds x.\n\n**Review skipped:** docs only\n');
});

test('done_preflight_refuses_override_marker', (t) => {
  const root = taskRepo(t, { baseConfig: { release: { enabled: true } } });
  assert.throws(
    () => preflight(root, { body: `${BEGIN}\nnot a header\n` }),
    (err) => err.message.startsWith('The PR body would drop changelog entries:\n  - ') && /commit override block/.test(err.hint),
  );
  assert.equal(preflight(root, { body: `${BEGIN}\nfeat: x\n${END}\n` }).releaseEnabled, true);
});

test('done_preflight_warns_without_base', (t) => {
  const root = taskRepo(t, { branch: false });
  const warning = 'the base branch could not be resolved, so the CHANGELOG and commit override checks were skipped.';
  assert.deepEqual(preflight(root), { body: '', releaseEnabled: false, warnings: [warning] });
  assert.throws(
    () => preflight(root, { config: preflightConfig(true) }),
    (err) => /^Not reviewed/.test(err.message) && err.warnings?.[0] === warning,
  );
});

test('baton done writes the base warning before the error of a later gate', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'baton-done-warn-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'trunk');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify({ workflow: { requireReview: true } }));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  git(root, 'checkout', '-qb', `${DEFAULT_CONFIG.git.branchPrefix}/1-x`);
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'done'], { cwd: root, env: { ...GIT_ENV, GH_TOKEN: '' }, encoding: 'utf8' });
  assert.equal(res.status, 1);
  const warning = res.stderr.indexOf('warning: the base branch could not be resolved');
  assert.ok(warning >= 0, res.stderr);
  assert.ok(warning < res.stderr.indexOf('baton: Not reviewed'), res.stderr);
});
