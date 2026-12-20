import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gatesRepo } from './helpers/gates-repo.mjs';

const kindMessages = (findings, kind) => findings.filter((f) => f.kind === kind).map((f) => f.message);
const DEV_PACKAGE = { 'package.json': JSON.stringify({ devDependencies: { knip: '5' } }) };

test('doctor lists applicable gates no step covers', async (t) => {
  const { doctor } = await gatesRepo(t, { validate: [{ name: 'secrets', run: 'true', gates: ['secrets'] }] }, DEV_PACKAGE);
  const { status, findings } = doctor();
  assert.equal(status, 1);
  const deps = 'a package.json with dependencies or a Cargo.toml exists';
  const pm = '. Record tools.package-manager first.';
  const uncovered = (gate, why, tail = pm) => `gate '${gate}' applies (${why}) but no step covers it and gates.skip doesn't list it${tail}`;
  assert.deepEqual(kindMessages(findings, 'gates'), [
    uncovered('install', deps),
    uncovered('format', 'always'),
    uncovered('lint', 'always'),
    uncovered('structure', 'always', '. Suggested: {"name":"structure","gates":["structure"],"run":"baton structure"}'),
    uncovered('unused-deps', deps),
    uncovered('audit', deps),
    uncovered('unit-tests', 'always'),
  ]);
});

test('doctor reports the structure gap until a step covers it', async (t) => {
  const gap = `gate 'structure' applies (always) but no step covers it and gates.skip doesn't list it. Suggested: {"name":"structure","gates":["structure"],"run":"baton structure"}`;
  const base = [{ name: 'check', run: 'true', gates: ['secrets', 'format', 'lint', 'unit-tests'] }];
  const { doctor } = await gatesRepo(t, { validate: base });
  assert.deepEqual(kindMessages(doctor().findings, 'gates'), [gap]);
  const structureStep = { name: 'structure', run: 'true', gates: ['structure'] };
  const { doctor: covered } = await gatesRepo(t, { validate: [structureStep, ...base] });
  assert.deepEqual(kindMessages(covered().findings, 'gates'), []);
  const { doctor: skipped } = await gatesRepo(t, { validate: base, gates: { skip: { structure: 'r' } } });
  assert.deepEqual(kindMessages(skipped().findings, 'gates'), []);
});

test('doctor reports a step with no gate', async (t) => {
  const { doctor } = await gatesRepo(t, { validate: [{ name: 'ci', run: 'true' }] });
  assert.ok(kindMessages(doctor().findings, 'gates').includes("step 'ci' covers no gate"));
});

test('doctor reports static gates after tests', async (t) => {
  const steps = [
    { name: 'test', run: 'true', gates: ['unit-tests'] },
    { name: 'check', run: 'true', gates: ['format', 'lint', 'secrets'] },
  ];
  const { doctor } = await gatesRepo(t, { validate: steps, gates: { skip: { structure: 'not under test' } } });
  assert.deepEqual(kindMessages(doctor().findings, 'gates'), ["step 'check' runs format, lint, secrets after 'test' (unit-tests)"]);
  const { doctor: inOrder } = await gatesRepo(t, { validate: [steps[1], steps[0]], gates: { skip: { structure: 'not under test' } } });
  assert.deepEqual(kindMessages(inOrder().findings, 'gates'), []);
});

test('doctor reports missing commit gates', async (t) => {
  const gates = ['secrets', 'format', 'lint', 'structure', 'unit-tests'];
  const commitStep = { name: 'all', run: 'true', gates, stages: ['commit', 'local', 'ci'] };
  const { baton, doctor } = await gatesRepo(t, { validate: [commitStep] });
  const missing = kindMessages(doctor().findings, 'worktree').filter((m) => m.includes('commit-gates'));
  assert.equal(missing.length, 1);
  assert.match(missing[0], /commit-gates.*missing.*run `baton hooks install`/);
  assert.equal(baton('hooks', 'install').status, 0);
  const after = doctor();
  assert.deepEqual(after.findings, [], JSON.stringify(after.findings));
  assert.equal(after.status, 0);

  // The commit gates run in linked worktrees, so the finding holds with the worktree guard off too.
  const { doctor: guardOff } = await gatesRepo(t, { hooks: { worktreeOnly: false }, validate: [commitStep] });
  const offFindings = kindMessages(guardOff().findings, 'worktree');
  assert.equal(offFindings.length, 1, JSON.stringify(offFindings));
  assert.match(offFindings[0], /commit-gates.*missing.*run `baton hooks install`/);

  // Without a commit-stage step there is nothing to report, even with no hook installed.
  const { doctor: localOnly } = await gatesRepo(t, { validate: [{ ...commitStep, stages: ['local', 'ci'] }] });
  assert.deepEqual(
    kindMessages(localOnly().findings, 'worktree').filter((m) => m.includes('commit-gates')),
    [],
  );
});

const GITIGNORE_FINDING = ".gitignore doesn't ignore .worktrees/ (add the line /.worktrees/ in a PR)";
const hasGitignoreFinding = (findings) => kindMessages(findings, 'worktree').includes(GITIGNORE_FINDING);

test('doctor reports a .gitignore without .worktrees', async (t) => {
  const { root, git, doctor } = await gatesRepo(t, {});
  assert.equal(hasGitignoreFinding(doctor().findings), false, 'the fixture ignores the folder');
  const commitGitignore = (text) => {
    writeFileSync(join(root, '.gitignore'), text);
    git('commit', '-qam', 'gitignore');
  };
  commitGitignore('node_modules/\n');
  assert.ok(hasGitignoreFinding(doctor().findings));
  // Only HEAD counts: a line not yet committed is not in the PR.
  writeFileSync(join(root, '.gitignore'), '/.worktrees/\n');
  assert.ok(hasGitignoreFinding(doctor().findings));
  // git keeps a leading space in the pattern, but drops trailing whitespace.
  commitGitignore('node_modules/\n .worktrees/\n');
  assert.ok(hasGitignoreFinding(doctor().findings));
  for (const form of ['/.worktrees/', '.worktrees/', '/.worktrees', '.worktrees  ']) {
    // Not the last line: git show output loses its trailing whitespace.
    commitGitignore(`${form}\nnode_modules/\n`);
    assert.equal(hasGitignoreFinding(doctor().findings), false, form);
  }
  git('rm', '-q', '.gitignore');
  git('commit', '-qm', 'no gitignore');
  assert.ok(hasGitignoreFinding(doctor().findings));

  const { doctor: off } = await gatesRepo(t, { hooks: { worktreeOnly: false } }, { '.gitignore': 'node_modules/\n' });
  assert.equal(hasGitignoreFinding(off().findings), false);
});

test('doctor reports each worktree outside .worktrees', async (t) => {
  const config = { validate: [{ name: 'all', run: 'true', gates: ['secrets', 'format', 'lint', 'structure', 'unit-tests'] }] };
  const withWorktrees = async (cfg) => {
    const repo = await gatesRepo(t, cfg);
    repo.git('worktree', 'add', '-q', '-b', 'inside-one', join(repo.root, '.worktrees', 'inside-one'));
    repo.git('worktree', 'add', '-q', '-b', 'old-spec', join(repo.root, 'old-spec'));
    repo.git('worktree', 'add', '-q', '--detach', join(repo.root, 'scratch'));
    return repo;
  };
  const { root, baton, doctor } = await withWorktrees(config);
  assert.equal(baton('hooks', 'install').status, 0);
  const { status, findings } = doctor();
  assert.deepEqual(findings, [
    { kind: 'worktree', message: `worktree old-spec is outside .worktrees/ (${join(root, 'old-spec')})` },
    { kind: 'worktree', message: `worktree (detached) is outside .worktrees/ (${join(root, 'scratch')})` },
  ]);
  assert.equal(status, 1);

  const { doctor: off } = await withWorktrees({ ...config, hooks: { worktreeOnly: false } });
  assert.deepEqual(kindMessages(off().findings, 'worktree'), []);
});

test('doctor reports a leftover worktreeRoot', async (t) => {
  const leftover = 'git.worktreeRoot is no longer used; worktrees always live in .worktrees/ (delete the key)';
  for (const hooks of [{}, { worktreeOnly: false }]) {
    const { doctor } = await gatesRepo(t, { git: { worktreeRoot: '../{repo}-worktrees' }, hooks });
    assert.ok(kindMessages(doctor().findings, 'config').includes(leftover), JSON.stringify(hooks));
  }
  const { doctor } = await gatesRepo(t, {});
  assert.ok(!kindMessages(doctor().findings, 'config').includes(leftover));
});
