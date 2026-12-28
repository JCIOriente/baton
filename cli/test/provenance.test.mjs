import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { latestVersion, loadProvenance, upstreamFindings } from '../lib/provenance.mjs';
import { BatonError, run } from '../lib/util.mjs';

const ok = (stdout) => () => ({ code: 0, stdout, stderr: '' });

test('latestVersion_reads_github_releases', async () => {
  let args;
  const gh = (a) => {
    args = a;
    return { code: 0, stdout: 'v7.0.1\n', stderr: '' };
  };
  assert.equal(await latestVersion('github:actions/checkout', { gh }), '7.0.1');
  assert.deepEqual(args, ['api', 'repos/actions/checkout/releases/latest', '--jq', '.tag_name']);
  assert.equal(await latestVersion('github:a/b', { gh: ok('2.0.0') }), '2.0.0');
});

test('latestVersion_github_failures_surface', async () => {
  const cases = [
    [() => ({ code: 1, stdout: '', stderr: 'HTTP 404' }), /HTTP 404/],
    [ok(''), /no tag_name/],
    [ok('null'), /no tag_name/],
    [
      () => {
        throw new BatonError("'gh' not found on PATH");
      },
      /not found on PATH/,
    ],
  ];
  for (const [gh, message] of cases) await assert.rejects(latestVersion('github:a/b', { gh }), message);
  await assert.rejects(latestVersion('github:nope', { gh: ok('v1') }), /bad github repo/);
});

test('run reports a timed-out command as an error', () => {
  assert.throws(() => run(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { timeout: 100 }), /timed out/);
});

test('upstreamFindings reports github releases outside the range and errors', async () => {
  const facts = [
    { id: 'a.one', file: 'f', anchor: 'x', pkg: 'github:o/old', requires: '>=1 <2' },
    { id: 'a.two', file: 'f', anchor: 'x', pkg: 'github:o/same', requires: '>=1 <2' },
    { id: 'a.three', file: 'f', anchor: 'x', pkg: 'github:o/broken', requires: '>=1 <2' },
  ];
  const gh = ([, path]) => {
    if (path.includes('/old/')) return { code: 0, stdout: 'v2.0.0', stderr: '' };
    if (path.includes('/same/')) return { code: 0, stdout: 'v1.4.0', stderr: '' };
    return { code: 1, stdout: '', stderr: 'boom' };
  };
  const findings = await upstreamFindings({ sources: [], facts }, { gh });
  assert.deepEqual(
    findings.map((f) => `${f.kind}:${f.fact}`),
    ['release:a.one', 'error:a.three'],
  );
  assert.equal(findings[0].latest, '2.0.0');
});

test('provenance.json tracks every action pinned in the release template', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const yml = readFileSync(join(root, 'templates/release/release.yml'), 'utf8');
  const pinned = [...new Set([...yml.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@/g)].map((m) => m[1]))];
  const tracked = loadProvenance(root)
    .facts.filter((f) => f.pkg.startsWith('github:'))
    .map((f) => f.pkg.slice(7));
  assert.deepEqual(tracked.sort(), pinned.sort());
});

test('upstreamFindings turns a throwing gh on a source into an error and still checks facts', async () => {
  const prov = {
    sources: [{ id: 's1', repo: 'o/r', baseline: { sha: 'a'.repeat(40) }, files: [] }],
    facts: [{ id: 'a.one', file: 'f', anchor: 'x', pkg: 'github:o/old', requires: '>=1 <2' }],
  };
  const gh = ([, path]) => {
    if (path.includes('/compare/')) throw new BatonError("'gh' not found on PATH");
    return { code: 0, stdout: 'v2.0.0', stderr: '' };
  };
  const findings = await upstreamFindings(prov, { gh });
  assert.deepEqual(
    findings.map((f) => `${f.kind}:${f.source ?? f.fact}`),
    ['error:s1', 'release:a.one'],
  );
  assert.match(findings[0].message, /not found on PATH/);
});

test('provenance: satisfies ranges, lockfile parsing, lint and consumer check', async () => {
  const { satisfies, installedVersions, lintProvenance, factsVsInstalled, loadProvenance } = await import('../lib/provenance.mjs');
  assert.ok(satisfies('19.3.1', '>=19.2 <20'));
  assert.ok(!satisfies('19.1.0', '>=19.2 <20'));
  assert.ok(!satisfies('6.0.0', '>=5.102 <6'));
  assert.ok(satisfies('v8.30.1', '>=8.19'));

  const root = mkdtempSync(join(tmpdir(), 'baton-lock-'));
  writeFileSync(
    join(root, 'package-lock.json'),
    JSON.stringify({
      packages: { '': {}, 'node_modules/react': { version: '19.1.0' }, 'node_modules/a/node_modules/@tanstack/query-core': { version: '5.96.2' } },
    }),
  );
  writeFileSync(
    join(root, 'pnpm-lock.yaml'),
    "lockfileVersion: '9.0'\n\npackages:\n\n  '@scope/pkg@1.2.3':\n    resolution: {}\n\n  react@19.3.1:\n    resolution: {}\n\nsnapshots:\n  react@19.3.1: {}\n",
  );
  writeFileSync(join(root, 'Cargo.lock'), '[[package]]\nname = "axum"\nversion = "0.8.9"\n');
  const v = installedVersions(root);
  assert.deepEqual([...v.get('npm:react')].sort(), ['19.1.0', '19.3.1']);
  assert.deepEqual([...v.get('npm:@tanstack/query-core')], ['5.96.2']);
  assert.deepEqual([...v.get('npm:@scope/pkg')], ['1.2.3']);
  assert.deepEqual([...v.get('crates:axum')], ['0.8.9']);

  const pluginRoot = new URL('../..', import.meta.url).pathname;
  assert.deepEqual(lintProvenance(pluginRoot), [], 'provenance.json matches the repo');
  const findings = factsVsInstalled(loadProvenance(pluginRoot), v);
  assert.deepEqual(findings.map((f) => `${f.pkg}@${f.installed}`).sort(), ['npm:@tanstack/query-core@5.96.2', 'npm:react@19.1.0']);
});
