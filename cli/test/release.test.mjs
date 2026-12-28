import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG, PUBLISH_TARGETS } from '../lib/config.mjs';
import { changelogGuard, overrideFindings, PUBLISH_STEP_NAMES, releaseEnabledIn, releaseFindings } from '../lib/release.mjs';
import { deepMerge } from '../lib/util.mjs';

const CHANGELOG_REFUSAL = 'CHANGELOG.md is generated at release. Revert it; the PR title is the changelog entry.';

test('changelogGuard: blocks a CHANGELOG.md edit when releases are enabled on the base branch', () => {
  const baseConfig = JSON.stringify({ release: { enabled: true, publish: [] } });
  const state = changelogGuard({ files: ['cli/baton.mjs', 'CHANGELOG.md'], releaseEnabled: releaseEnabledIn(baseConfig) });
  assert.deepEqual(state, { ok: false, reason: CHANGELOG_REFUSAL });
  assert.ok(changelogGuard({ files: ['cli/baton.mjs', 'docs/CHANGELOG.md'], releaseEnabled: true }).ok, 'only the root changelog is generated');
});

test('changelogGuard: allows a CHANGELOG.md edit when the base branch has releases off or no config', () => {
  const files = ['.baton/config.json', 'CHANGELOG.md'];
  // The worktree may turn releases on in this PR; only the base branch's config counts.
  for (const baseConfig of [JSON.stringify({ release: { enabled: false, publish: [] } }), JSON.stringify({ stacks: [] }), '', '{ not json']) {
    assert.ok(changelogGuard({ files, releaseEnabled: releaseEnabledIn(baseConfig) }).ok, baseConfig);
  }
});

// release-please reads everything after the first BEGIN marker of a merged PR body, up to the
// next END marker or the end of the body, as that commit's message.
const BEGIN = 'BEGIN_COMMIT_OVERRIDE';
const END = 'END_COMMIT_OVERRIDE';

test('overrideFindings_none_without_marker', () => {
  assert.deepEqual(overrideFindings(''), []);
  assert.deepEqual(overrideFindings('Closes #1\n\nAdds a commit override block check.\n\nValidated: make ci\n'), []);
});

test('overrideFindings_accepts_well_formed_block', () => {
  const body = [
    'Closes #1',
    '',
    'Two changes in one PR.',
    '',
    BEGIN,
    'feat(cli): add x',
    '',
    'fix!: drop y',
    'BREAKING CHANGE: y is gone',
    'Release-As: 1.0.0',
    'docs: note z',
    'deps: bump w',
    END,
    '',
    'Validated: make ci',
  ].join('\n');
  assert.deepEqual(overrideFindings(body), []);
  assert.deepEqual(overrideFindings(`  ${BEGIN}  \nperf(a-b): faster\n${END}`), [], 'surrounding spaces on the marker lines are fine');
  assert.deepEqual(overrideFindings(`Closes #1\r\n\r\n${BEGIN}\r\nfeat: x\r\nRelease-As: 1.2.3\r\n${END}\r\n`), [], 'CRLF line endings');
});

test('overrideFindings_rejects_marker_in_prose', () => {
  for (const body of [`This PR documents the ${BEGIN} block.`, `Use \`${BEGIN}\` to override.`, `Mentions ${END} only.`]) {
    const findings = overrideFindings(body);
    assert.equal(findings.length, 1, body);
    assert.match(findings[0], /in a line of text instead of on its own line/);
  }
  const proseThenBlock = `See the ${BEGIN} rule.\n\n${BEGIN}\nfeat: x\n${END}`;
  assert.equal(overrideFindings(proseThenBlock).length, 1, 'a mention before a real block is still read as the start');
});

test('overrideFindings_rejects_unterminated_block', () => {
  assert.deepEqual(overrideFindings(`${BEGIN}\nfeat: x\n`), [
    `the commit override block has no ${END} line, so release-please would read the rest of the body as commits.`,
  ]);
  assert.deepEqual(overrideFindings(`feat: x\n${END}`), [`a ${END} line has no block to close.`]);
  assert.deepEqual(overrideFindings(`${BEGIN}\nfeat: x\n${END}\n${END}`), [`a ${END} line has no block to close.`], 'a stray END after the block');
  assert.deepEqual(overrideFindings(`${BEGIN}\nfeat: x\n${END}\n${BEGIN}\nfix: y\n${END}`), [
    'a second commit override block is ignored by release-please: put every entry in the first block.',
    `a ${END} line has no block to close.`,
  ]);
});

test('overrideFindings_rejects_non_conventional_line', () => {
  const findings = overrideFindings(`${BEGIN}\nfeat: x\nThis adds x, which we wanted.\nFeat x\nRelease-As: next\n${END}`);
  assert.deepEqual(findings, [
    'not a Conventional Commit header or a Release-As / BREAKING CHANGE footer inside the commit override block: "This adds x, which we wanted."',
    'not a Conventional Commit header or a Release-As / BREAKING CHANGE footer inside the commit override block: "Feat x"',
    'not a Conventional Commit header or a Release-As / BREAKING CHANGE footer inside the commit override block: "Release-As: next"',
  ]);
  assert.deepEqual(
    overrideFindings(`${BEGIN}\n    feat: x\nnote: y\n${END}`),
    [
      'not a Conventional Commit header or a Release-As / BREAKING CHANGE footer inside the commit override block: "    feat: x"',
      'not a Conventional Commit header or a Release-As / BREAKING CHANGE footer inside the commit override block: "note: y"',
    ],
    'an indented line and an unknown type',
  );
});

test('baton done refuses a PR body that misuses the commit override marker when releases are enabled, offline', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const refusal = 'The PR body would drop changelog entries';
  // No remote is configured, so nothing can reach the network: a run past the check fails at push.
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GH_TOKEN: '' };
  const sh = (root, ...args) => {
    const res = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, env, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
  };
  const repo = (enabled) => {
    const root = mkdtempSync(join(tmpdir(), 'baton-done-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    sh(root, 'init', '-q', '-b', 'main');
    mkdirSync(join(root, '.baton'));
    writeFileSync(join(root, '.baton/config.json'), JSON.stringify({ release: { enabled }, workflow: { requireReview: true } }));
    sh(root, 'add', '-A');
    sh(root, 'commit', '-qm', 'init');
    sh(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    sh(root, 'checkout', '-qb', `${DEFAULT_CONFIG.git.branchPrefix}/1-x`);
    writeFileSync(join(root, 'x.txt'), 'x\n');
    sh(root, 'add', '-A');
    sh(root, 'commit', '-qm', 'x');
    return root;
  };
  const bodyFile = (root, text) => {
    const path = join(root, '.git', 'pr-body.md');
    writeFileSync(path, text);
    return path;
  };
  const done = (root, ...args) => spawnSync(process.execPath, [cli, 'done', ...args], { cwd: root, env, encoding: 'utf8' });

  const enabled = repo(true);
  const prose = done(enabled, '--draft', '--body-file', bodyFile(enabled, `Explains the ${BEGIN} rule.\n`));
  assert.notEqual(prose.status, 0);
  assert.ok(prose.stderr.includes(refusal), prose.stderr);
  assert.match(prose.stderr, /commit override block/, 'says how to refer to it in prose');
  const skipReason = done(enabled, '--skip-review', `see ${BEGIN}`);
  assert.ok(skipReason.stderr.includes(refusal), 'the generated parts of the body are checked too');

  const wellFormed = done(enabled, '--draft', '--body-file', bodyFile(enabled, `${BEGIN}\nfeat: x\n${END}\n`));
  assert.ok(!wellFormed.stderr.includes(refusal), wellFormed.stderr);
  assert.match(wellFormed.stderr, /push/);

  // The base branch decides: turning releases off in the task branch doesn't skip the check.
  const turningOff = repo(true);
  writeFileSync(join(turningOff, '.baton/config.json'), JSON.stringify({ release: { enabled: false }, workflow: { requireReview: true } }));
  sh(turningOff, 'commit', '-qam', 'disable releases');
  assert.ok(done(turningOff, '--draft', '--body-file', bodyFile(turningOff, `Explains the ${BEGIN} rule.\n`)).stderr.includes(refusal));

  const disabled = repo(false);
  const allowed = done(disabled, '--draft', '--body-file', bodyFile(disabled, `Explains the ${BEGIN} rule.\n`));
  assert.notEqual(allowed.status, 0, 'fails later, at push: there is no remote');
  assert.ok(!allowed.stderr.includes(refusal), allowed.stderr);
  assert.match(allowed.stderr, /push/);
});

const STEP_NAMES = { npm: 'Publish to npm', crates: 'Publish to crates.io' };
const releaseConfig = (publish = []) => deepMerge(DEFAULT_CONFIG, { release: { enabled: true, publish } });
const releaseMessages = (config, files) =>
  releaseFindings({ config, files }).map((f) => {
    assert.equal(f.kind, 'release');
    return f.message;
  });
// A synthetic release workflow in the new layout; `extraJobs` are raw job blocks appended after `publish`.
const releaseWorkflow = (targets, { environment = 'publish', extraJobs = '' } = {}) => {
  const publish =
    targets.length === 0
      ? ''
      : [
          '  publish:',
          '    needs: [release-please, build-npm, verify-crates]',
          ...(environment ? [`    environment: ${environment}`] : []),
          '    runs-on: ubuntu-latest',
          '    steps:',
          ...targets.map((t) => `      - name: ${STEP_NAMES[t]}\n        run: echo ${t}`),
          '',
        ].join('\n');
  return `jobs:\n  release-please:\n    runs-on: ubuntu-latest\n${publish}${extraJobs}`;
};
const releaseRepo = (workflow) => ({
  'release-please-config.json': JSON.stringify({ 'include-component-in-tag': false, 'include-v-in-tag': true, packages: { '.': {} } }),
  '.release-please-manifest.json': '{ ".": "0.1.0" }',
  '.github/workflows/release.yml': workflow,
  'package.json': '{ "name": "x" }',
  'Cargo.toml': '[package]\nname = "x"\n',
});

test('releaseFindings_reports_old_publish_jobs', () => {
  for (const job of ['publish-npm', 'publish-crates']) {
    const files = releaseRepo(releaseWorkflow(['npm'], { extraJobs: `  ${job}:\n    needs: release-please\n` }));
    const found = releaseMessages(releaseConfig(['npm']), files);
    assert.equal(found.length, 1, job);
    assert.match(found[0], new RegExp(`${job}.*re-run the release step of baton:init.*environment.*publish`));
  }
  const old = releaseRepo('jobs:\n  release-please:\n    runs-on: x\n  publish-npm:\n    needs: release-please\n');
  assert.match(releaseMessages(releaseConfig(['npm']), old).join('\n'), /publish-npm.*re-run the release step of baton:init/);
});

test('releaseFindings_reports_publish_job_outside_publish_environment', () => {
  for (const environment of [null, 'production']) {
    const found = releaseMessages(releaseConfig(['npm']), releaseRepo(releaseWorkflow(['npm'], { environment })));
    assert.equal(found.length, 1, String(environment));
    assert.match(found[0], /publish job.*environment: publish/);
  }
  // An `environment: publish` in a later job doesn't count for the publish job.
  const elsewhere = releaseWorkflow(['npm'], { environment: null, extraJobs: '  other:\n    environment: publish\n' });
  assert.equal(releaseMessages(releaseConfig(['npm']), releaseRepo(elsewhere)).length, 1);
});

test('releaseFindings_reports_missing_target_step', () => {
  const config = releaseConfig(['npm', 'crates']);
  const onlyNpm = releaseMessages(config, releaseRepo(releaseWorkflow(['npm'])));
  assert.deepEqual(onlyNpm, ["release.publish has 'crates' but the publish job in .github/workflows/release.yml has no 'Publish to crates.io' step."]);
  const noJob = releaseMessages(releaseConfig(['npm']), releaseRepo(releaseWorkflow([])));
  assert.deepEqual(noJob, ["release.publish has 'npm' but the publish job in .github/workflows/release.yml has no 'Publish to npm' step."]);
  // A step in another job doesn't count.
  const other = releaseWorkflow([], { extraJobs: '  other:\n    steps:\n      - name: Publish to npm\n' });
  assert.equal(releaseMessages(releaseConfig(['npm']), releaseRepo(other)).length, 1);
});

test('releaseFindings_accepts_equivalent_spellings', () => {
  const check = (workflow) => releaseMessages(releaseConfig(['npm']), releaseRepo(workflow));
  const base = releaseWorkflow(['npm']);
  for (const spelling of [
    '"publish"',
    "'publish'",
    'publish # the release gate',
    '{ name: publish }',
    '{ name: "publish", url: x }',
    '{ url: x, name: publish }',
  ]) {
    assert.deepEqual(check(base.replace('environment: publish', `environment: ${spelling}`)), [], spelling);
  }
  assert.deepEqual(check(base.replace('environment: publish', 'environment:\n      # gate\n      name: publish\n      url: x')), [], 'block form');
  assert.equal(check(base.replace('environment: publish', 'environment:\n      name: production')).length, 1);
  assert.deepEqual(check(base.replace('- name: Publish to npm', '- name: "Publish to npm"')), [], 'quoted step name');
  assert.deepEqual(check(base.replace('- name: Publish to npm', "-   name: 'Publish to npm' # last step")), [], 'spaced dash, comment');
  assert.deepEqual(
    check(base.replace('      - name: Publish to npm', "      - if: steps.registry.outputs.published != 'true'\n        name: Publish to npm")),
    [],
    'name after another step key',
  );
  const nested = base.replace('    environment: publish\n', '').replace('        run: echo npm', '        with:\n          environment: publish');
  assert.equal(check(nested).length, 1, 'environment under a step is not the job environment');
  assert.deepEqual(check(base.replace(/\n/g, '\r\n')), [], 'CRLF');
  assert.deepEqual(check(base.replace(/^( +)/gm, '$1$1')), [], '4-space indentation');
  assert.deepEqual(check(`env:\n  publish: yes\n${base}`), [], 'env block before jobs');
  assert.deepEqual(check(base.replace('    runs-on', '  # note\n    runs-on')), [], 'comment inside the job');
  assert.deepEqual(check(base.replace('  publish:', '  publish: # last')), [], 'job header comment');
});

test('releaseFindings: every known publish target has a step name, and an unknown one does not throw', () => {
  for (const target of PUBLISH_TARGETS) assert.ok(PUBLISH_STEP_NAMES[target], target);
  assert.doesNotThrow(() => releaseMessages(releaseConfig(['nope']), releaseRepo(releaseWorkflow([]))));
});

test('releaseFindings_accepts_new_layout', () => {
  assert.deepEqual(releaseMessages(releaseConfig(['npm', 'crates']), releaseRepo(releaseWorkflow(['npm', 'crates']))), []);
  assert.deepEqual(releaseMessages(releaseConfig(['crates']), releaseRepo(releaseWorkflow(['crates']))), []);
  assert.deepEqual(releaseMessages(releaseConfig([]), releaseRepo(releaseWorkflow([]))), []);
});

// The baton:init release step's trim of templates/release/release.yml for `publish`: a marker line
// deletes the job or step block below it (the comments under the marker, the key or `- ` line, every
// more-indented line and the blank lines that follow) unless its target is kept, and kept blocks
// lose only the marker line. Deleted job names leave `publish`'s `needs:`. When no publish step is
// left, `publish` goes with the comment above it, and so does the `# Publishing:` comment block.
const INIT_MARKER = /^( *)# baton:init: keep this (job|step) only when release\.publish has "(\w+)"$/;
const TARGET_JOBS = { npm: ['build-npm', 'dry-run-npm'], crates: ['verify-crates'] };
const lineIndent = (line) => line.length - line.trimStart().length;
const trimReleaseTemplate = (yml, publish) => {
  const lines = yml.split('\n');
  const out = [];
  const deletedJobs = [];
  for (let i = 0; i < lines.length; i++) {
    const marker = lines[i].match(INIT_MARKER);
    if (!marker) {
      out.push(lines[i]);
      continue;
    }
    if (publish.includes(marker[3])) continue;
    const indent = marker[1].length;
    let k = i + 1;
    while (k < lines.length && lineIndent(lines[k]) === indent && lines[k].trim().startsWith('#')) k++;
    if (marker[2] === 'job') deletedJobs.push(lines[k].trim().replace(/:$/, ''));
    k++;
    while (k < lines.length && (!lines[k].trim() || lineIndent(lines[k]) > indent)) k++;
    i = k - 1;
  }
  const trimmed = out.join('\n').replace(
    /^( {4}needs: \[)(.*)\]$/m,
    (_, head, list) =>
      `${head}${list
        .split(', ')
        .filter((n) => !deletedJobs.includes(n))
        .join(', ')}]`,
  );
  if (/^ {6}- /m.test(trimmed.split(/^ {2}publish:$/m)[1] ?? '')) return trimmed;
  return trimmed.replace(/(?:^ {2}#.*\n)*^ {2}publish:\n[\s\S]*$/m, '').replace(/^ {2}# Publishing:.*\n(?: {2}#.*\n)*\n*/m, '');
};
// Job name -> the jobs its `needs:` names, scalar or list form.
const jobNeeds = (yml) => {
  const jobs = {};
  let current = null;
  for (const line of yml.split(/^jobs:$/m)[1].split('\n')) {
    const key = line.match(/^ {2}([\w-]+):$/);
    if (key) {
      current = key[1];
      jobs[current] = [];
    }
    const needs = current && line.match(/^ {4}needs: (.*)$/);
    if (needs)
      jobs[current] = needs[1]
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((n) => n.trim());
  }
  return jobs;
};

test('releaseFindings: the release template trimmed by baton:init for each target reports nothing', () => {
  const template = readFileSync(new URL('../../templates/release/release.yml', import.meta.url), 'utf8');
  for (const publish of [['npm', 'crates'], ['npm'], ['crates'], []]) {
    const yml = trimReleaseTemplate(template, publish);
    const label = `publish ${JSON.stringify(publish)}`;
    assert.doesNotMatch(yml, /baton:init: keep/, `${label}: no marker left`);
    const needs = jobNeeds(yml);
    const jobs = Object.keys(needs);
    assert.equal(jobs.includes('publish'), publish.length > 0, `${label}: publish job`);
    if (!publish.length) assert.doesNotMatch(yml, /# Publishing:/, `${label}: no publishing comment`);
    for (const [target, targetJobs] of Object.entries(TARGET_JOBS)) {
      const kept = publish.includes(target);
      for (const name of targetJobs) assert.equal(jobs.includes(name), kept, `${label}: job ${name}`);
      assert.equal(yml.includes(`name: ${PUBLISH_STEP_NAMES[target]}\n`), kept, `${label}: step ${PUBLISH_STEP_NAMES[target]}`);
    }
    for (const [name, list] of Object.entries(needs)) {
      for (const need of list) assert.ok(jobs.includes(need), `${label}: ${name} needs ${need}`);
    }
    assert.deepEqual(releaseMessages(releaseConfig(publish), releaseRepo(yml)), [], label);
  }
});

test('releaseFindings: reports each mismatch between the release config and the repo', () => {
  const on = releaseConfig;
  const goodTags = JSON.stringify({ 'include-component-in-tag': false, 'include-v-in-tag': true, packages: { '.': {} } });
  const workflow = (...targets) => releaseWorkflow(targets);
  const complete = {
    'release-please-config.json': goodTags,
    '.release-please-manifest.json': '{ ".": "0.1.0" }',
    '.github/workflows/release.yml': workflow(),
  };
  const messages = releaseMessages;

  assert.deepEqual(messages(DEFAULT_CONFIG, {}), []);
  assert.deepEqual(messages(on(), complete), []);

  const [missing] = messages(on(), { 'release-please-config.json': goodTags });
  assert.match(missing, /release\.enabled is true.*\.release-please-manifest\.json, \.github\/workflows\/release\.yml/);
  const [leftover] = messages(DEFAULT_CONFIG, { '.github/workflows/release.yml': workflow() });
  assert.match(leftover, /release\.enabled is false.*\.github\/workflows\/release\.yml/);

  for (const tags of [
    { 'include-v-in-tag': true },
    { 'include-component-in-tag': false, 'include-v-in-tag': false },
    { 'include-component-in-tag': false, 'include-v-in-tag': true, packages: { '.': { 'include-component-in-tag': true } } },
  ]) {
    const found = messages(on(), { ...complete, 'release-please-config.json': JSON.stringify(tags) });
    assert.equal(found.length, 1, JSON.stringify(tags));
    assert.match(found[0], /include-component-in-tag: false.*include-v-in-tag: true/);
  }
  assert.match(messages(on(), { ...complete, 'release-please-config.json': '{ nope' })[0], /not valid JSON/);

  const npmJobs = { ...complete, '.github/workflows/release.yml': workflow('npm') };
  assert.match(messages(on(['npm']), npmJobs).join('\n'), /npm.*no root package\.json/);
  assert.match(messages(on(['npm']), { ...npmJobs, 'package.json': '{ "private": true }' }).join('\n'), /npm.*private/);
  assert.match(messages(on(['npm']), { ...npmJobs, 'package.json': '{ "private": "true" }' }).join('\n'), /npm.*private/, 'npm refuses any truthy private');
  assert.deepEqual(messages(on(['npm']), { ...npmJobs, 'package.json': '{ "name": "x" }' }), []);

  const crateJobs = { ...complete, '.github/workflows/release.yml': workflow('crates') };
  assert.match(messages(on(['crates']), crateJobs).join('\n'), /crates.*no root Cargo\.toml/);
  assert.match(messages(on(['crates']), { ...crateJobs, 'Cargo.toml': '[package]\nname = "x"\npublish = false\n' }).join('\n'), /crates.*publish = false/);
  assert.deepEqual(messages(on(['crates']), { ...crateJobs, 'Cargo.toml': '[package]\nname = "x"\n' }), []);
});
