import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG, loadConfig, validateConfig } from '../lib/config.mjs';
import { branchName, git, issueFromBranch, parseWorktreeList } from '../lib/git.mjs';
import { parseDependencies, priorityOf, rankClaimable, statusOf, unblockable } from '../lib/tasks.mjs';
import { deepMerge, slugify } from '../lib/util.mjs';

const labels = DEFAULT_CONFIG.tasks.labels;

test('parseDependencies reads Depends on / Blocked by lines, ignores other refs', () => {
  const body = 'See #99 for context.\n\nDepends on: #12, #14\n- Blocked by: #3\nother/repo#7 is unrelated';
  assert.deepEqual(parseDependencies(body), [3, 12, 14]);
  assert.deepEqual(parseDependencies('Depends on: other/repo#5'), []);
  assert.deepEqual(parseDependencies(''), []);
});

test('priorityOf parses priority labels, unprioritized sorts last', () => {
  assert.equal(priorityOf([{ name: 'priority:p1' }], 'priority:'), 1);
  assert.equal(priorityOf(['bug'], 'priority:'), 99);
});

test('statusOf prefers review > in-progress > blocked > ready', () => {
  assert.equal(statusOf({ state: 'OPEN', labels: [{ name: labels.ready }, { name: labels.inProgress }] }, labels), 'in-progress');
  assert.equal(statusOf({ state: 'CLOSED', labels: [] }, labels), 'done');
  assert.equal(statusOf({ state: 'OPEN', labels: [] }, labels), 'triage');
});

test('rankClaimable filters assigned and dependency-blocked tasks, sorts by priority then number', () => {
  const ready = [{ name: labels.ready }];
  const tasks = [
    { number: 5, body: '', labels: [...ready, { name: 'priority:p2' }], assignees: [] },
    { number: 6, body: 'Depends on: #1', labels: [...ready, { name: 'priority:p0' }], assignees: [] },
    { number: 7, body: '', labels: [...ready, { name: 'priority:p0' }], assignees: [{ login: 'x' }] },
    { number: 8, body: 'Depends on: #2', labels: [...ready, { name: 'priority:p0' }], assignees: [] },
    { number: 3, body: '', labels: [...ready, { name: 'priority:p2' }], assignees: [] },
  ];
  const open = new Set([1, 3, 5, 6, 7, 8]);
  assert.deepEqual(
    rankClaimable(tasks, labels, open).map((t) => t.number),
    [8, 3, 5],
  );
});

test('branch names round-trip to issue numbers', () => {
  const cfg = DEFAULT_CONFIG;
  const b = branchName(cfg, 42, 'Validar asistencia a convenciones!');
  assert.equal(b, 'task/42-validar-asistencia-a-convenciones');
  assert.equal(issueFromBranch(cfg, b), 42);
  assert.equal(issueFromBranch(cfg, 'task/42'), 42);
  assert.equal(issueFromBranch(cfg, 'feature/42-x'), null);
  assert.equal(issueFromBranch(cfg, 'task/42abc'), null);
});

test('slugify strips accents and caps length', () => {
  assert.equal(slugify('Gestión de Organizaciones Locales'), 'gestion-de-organizaciones-locales');
  assert.ok(slugify('a'.repeat(100)).length <= 40);
});

test('parseWorktreeList reads porcelain output', () => {
  const out = 'worktree /r\nHEAD abc\nbranch refs/heads/main\n\nworktree /w/task-1\nHEAD def\nbranch refs/heads/task/1-x\nlocked\n';
  assert.deepEqual(
    parseWorktreeList(out).map((w) => [w.path, w.branch, w.locked]),
    [
      ['/r', 'main', false],
      ['/w/task-1', 'task/1-x', true],
    ],
  );
});

test('deepMerge replaces arrays and merges objects', () => {
  const merged = deepMerge(DEFAULT_CONFIG, { stacks: ['rust'], git: { baseBranch: 'develop' } });
  assert.deepEqual(merged.stacks, ['rust']);
  assert.equal(merged.git.baseBranch, 'develop');
  assert.equal(merged.git.remote, 'origin');
});

test('validateConfig flags unknown stacks and bad validate entries', () => {
  const bad = deepMerge(DEFAULT_CONFIG, { stacks: ['cobol'], validate: [{ name: 'x' }] });
  const problems = validateConfig(bad);
  assert.equal(problems.length, 2);
  assert.deepEqual(validateConfig(DEFAULT_CONFIG), []);
});

test('defaultConfig_worktreeOnly_on', (t) => {
  assert.equal(DEFAULT_CONFIG.hooks.worktreeOnly, true);
  const root = mkdtempSync(join(tmpdir(), 'baton-wto-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(['init', '-q'], { cwd: root });
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify({ hooks: { factGate: true } }));
  assert.equal(loadConfig(root).config.hooks.worktreeOnly, true);
});

test('validateConfig_rejects_non_boolean_worktreeOnly', () => {
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { hooks: { worktreeOnly: 'yes' } })), ['hooks.worktreeOnly must be a boolean']);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { hooks: { worktreeOnly: false } })), []);
});

test('validateConfig requires instructions for custom phases', () => {
  const cfg = deepMerge(DEFAULT_CONFIG, { workflow: { phases: ['spec', 'security-audit'] } });
  assert.match(validateConfig(cfg)[0], /security-audit/);
  const ok = deepMerge(cfg, { workflow: { custom: { 'security-audit': 'docs/process/audit.md' } } });
  assert.deepEqual(validateConfig(ok), []);
});

test('validateConfig: release.enabled requires the squash merge strategy', () => {
  const cfg = deepMerge(DEFAULT_CONFIG, { git: { mergeStrategy: 'merge' }, release: { enabled: true } });
  assert.deepEqual(validateConfig(cfg), ['release.enabled requires git.mergeStrategy squash: every commit on the base branch must be a Conventional Commit.']);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { release: { enabled: true, publish: ['npm', 'crates'] } })), []);
});

test('validateConfig: release.publish requires release.enabled', () => {
  const cfg = deepMerge(DEFAULT_CONFIG, { release: { publish: ['npm'] } });
  assert.deepEqual(validateConfig(cfg), ['release.publish requires release.enabled.']);
});

test('validateConfig: rejects unknown publish targets and wrongly typed release keys', () => {
  const unknown = deepMerge(DEFAULT_CONFIG, { release: { enabled: true, publish: ['pypi'] } });
  assert.deepEqual(validateConfig(unknown), ["unknown release.publish target 'pypi' (known: npm, crates)."]);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { release: { enabled: 'yes' } })), ['release.enabled must be a boolean']);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { release: { publish: 'npm' } })), ['release.publish must be an array']);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { release: true })), ['release must be an object']);
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, { release: null })), ['release must be an object']);
});

test('DEFAULT_CONFIG: releases are off, and a config without the key loads that way', (t) => {
  assert.deepEqual(DEFAULT_CONFIG.release, { enabled: false, publish: [] });
  const root = mkdtempSync(join(tmpdir(), 'baton-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(['init', '-q'], { cwd: root });
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify({ stacks: [] }));
  assert.deepEqual(loadConfig(root).config.release, { enabled: false, publish: [] });
});

test('unblockable: only blocked tasks whose declared deps are all closed', () => {
  const tasks = [
    { number: 1, body: 'Depends on: #10' },
    { number: 2, body: 'Depends on: #10, #11' },
    { number: 3, body: 'blocked waiting on a product decision' },
  ];
  assert.deepEqual(
    unblockable(tasks, new Set([11])).map((t) => t.number),
    [1],
  );
});
