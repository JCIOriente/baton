import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { formatSummary, runSetup, runStage, stageJson, timeTriggerLine } from '../lib/verify.mjs';

const deployables = [{ path: '.' }, { path: 'web' }, { path: 'api' }];
const steps = [
  { name: 'root', run: 'true', gates: ['lint'] },
  { name: 'webstep', run: 'true', cwd: 'web', gates: ['tests'] },
  { name: 'multi', run: 'true', deployables: ['.', 'api'], gates: ['types'] },
];
const quiet = { onLine: () => {}, stdout: 'ignore' };
const opts = { stage: 'local', label: 'verify', deployables, ...quiet };
const run = (extra, list = steps, deps = deployables) => runStage(list, process.cwd(), { ...opts, deployables: deps, ...extra });
const names = (res) => res.results.map((r) => r.name);
// `web` has no cwd on disk in this repo, so those steps fail; selection is what is asserted.
const cwdSafe = steps.map((s) => (s.cwd ? { ...s, cwd: 'cli' } : s));

test('runStage slices by deployable and repo without overlap', () => {
  const deps = [{ path: '.' }, { path: 'cli' }];
  const list = [
    { name: 'root', run: 'true', gates: ['lint'] },
    { name: 'sub', run: 'true', cwd: 'cli', gates: ['tests'] },
    { name: 'dot', run: 'true', deployables: ['.'], gates: ['types'] },
  ];
  const slices = [run({ repo: true }, list, deps), ...deps.map((d) => run({ deployable: d.path }, list, deps))];
  assert.deepEqual(names(slices[0]), ['root']);
  assert.deepEqual(slices.flatMap(names).sort(), ['dot', 'root', 'sub']);
  assert.equal(slices[2].deployable, 'cli');
  assert.equal(slices[0].repo, true);
  assert.equal(slices[2].narrowed, true);
  assert.equal(typeof slices[2].elapsedMs, 'number');
  assert.equal(stageJson(slices[2]).narrowed, true);
});

test('runStage runs a step listing several paths in each of their slices', () => {
  const deps = [{ path: '.' }, { path: 'cli' }, { path: 'api' }];
  const list = [{ name: 'multi', run: 'true', deployables: ['.', 'api'], gates: ['types'] }];
  assert.deepEqual(names(run({ deployable: '.' }, list, deps)), ['multi']);
  assert.deepEqual(names(run({ deployable: 'api' }, list, deps)), ['multi']);
  assert.throws(() => run({ deployable: 'cli' }, list, deps), { message: "No steps for deployable 'cli' in stage 'local'" });
});

test('runStage with a single . entry splits deployable and repo steps', () => {
  const one = [{ path: '.' }];
  assert.deepEqual(names(run({ deployable: '.' }, cwdSafe, one)), ['webstep', 'multi']);
  assert.deepEqual(names(run({ repo: true }, cwdSafe, one)), ['root']);
});

test('runStage intersects a slice with --only', () => {
  const deps = [{ path: '.' }, { path: 'cli' }];
  assert.deepEqual(names(run({ deployable: 'cli', only: 'tests' }, cwdSafe, deps)), ['webstep']);
  assert.throws(
    () => run({ deployable: 'cli', only: 'lint' }, cwdSafe, deps),
    (e) => e.message === "No step or gate named 'lint' in stage 'local' for deployable 'cli'" && e.hint === "Steps in stage 'local': root, webstep, multi.",
  );
  assert.throws(() => run({ repo: true, only: 'tests' }, cwdSafe, deps), {
    message: "No step or gate named 'tests' in stage 'local' for the repo steps",
  });
});

test('runStage refuses both slices and unknown deployables', () => {
  assert.throws(() => run({ deployable: 'web', repo: true }), { message: "--deployable and --repo can't be used together" });
  assert.throws(() => run({ deployable: 'nope' }), { message: "No deployable 'nope' (recorded: ., web, api)" });
  assert.throws(() => run({ deployable: 'nope' }, steps, []), { message: "No deployable 'nope' (recorded: none)" });
  assert.throws(() => run({ deployable: 'api' }, [steps[0]]), { message: "No steps for deployable 'api' in stage 'local'" });
  assert.throws(() => run({ repo: true }, [steps[2]]), { message: "No repo steps in stage 'local'" });
});

test('runStage reads the clock at call time', () => {
  const ticks = [1000, 4500];
  const res = run({ now: () => ticks.shift() }, [steps[0]]);
  assert.equal(res.elapsedMs, 3500);
});

const full = (extra) => ({ narrowed: false, elapsedMs: 12.4 * 60000, results: [{ status: 'passed' }, { status: 'failed' }], ...extra });
const LINE =
  'verify took 12.4 min, over verify.maxMinutes (10): split the gate (stacks/common.md, Size and structure): static checks and tests in separate steps, per-deployable runs with --repo and --deployable, CI jobs in parallel (templates/ci.yml).';

test('timeTriggerLine fires only for a full run over the limit', () => {
  assert.equal(timeTriggerLine(full(), 10), LINE);
  assert.equal(timeTriggerLine(full({ elapsedMs: 9 * 60000 }), 10), null);
  assert.equal(timeTriggerLine(full({ elapsedMs: 10 * 60000 }), 10), null);
  assert.equal(timeTriggerLine(full({ results: [{ status: 'failed' }, { status: 'not-run' }] }), 10), null);
  assert.equal(timeTriggerLine(full({ narrowed: true }), 10), null);
  assert.equal(timeTriggerLine(full(), undefined), null);
});

test('formatSummary prints the narrowed line for a slice', () => {
  const base = { stage: 'verify', results: [{ name: 'a', gates: [], status: 'passed', blocking: true }], notInStage: [], skipped: [], narrowed: true };
  const last = (res) => formatSummary(res).split('\n').at(-1);
  assert.equal(last({ ...base, deployable: 'web' }), 'Narrowed run (--deployable web): not a gate run.');
  assert.equal(last({ ...base, repo: true }), 'Narrowed run (--repo): not a gate run.');
  assert.equal(last({ ...base, deployable: 'web', only: 't' }), 'Narrowed run (--deployable web --only t): not a gate run.');
  assert.equal(last({ ...base, repo: true, only: 't' }), 'Narrowed run (--repo --only t): not a gate run.');
  assert.equal(last({ ...base, only: 't' }), 'Narrowed run (--only t): not a gate run.');
});

test('formatSummary lists a deployable skip after the gates.skip entries', () => {
  const res = {
    stage: 'verify',
    results: [{ name: 'a', gates: [], status: 'passed', blocking: true }],
    notInStage: [],
    skipped: [{ gate: 'audit', reason: 'offline' }],
    deployableSkips: [{ path: 'web', gate: 'e2e', reason: 'no browser' }],
  };
  assert.match(formatSummary(res), /skipped gates: audit \(offline\), e2e \(web: no browser\)/);
});

test('runStage collects the entries skips', () => {
  const res = run({ skip: { audit: 'offline' } }, [steps[0]], [{ path: '.' }, { path: 'web', skip: { e2e: 'no browser' } }]);
  assert.deepEqual(res.deployableSkips, [{ path: 'web', gate: 'e2e', reason: 'no browser' }]);
  assert.deepEqual(stageJson(res).skipped, [{ gate: 'audit', reason: 'offline' }]);
});

test('runStage starts the clock before its first step runs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'baton-clock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = () => (existsSync(join(dir, 'marker')) ? 60000 : 0);
  const res = runStage([{ name: 'mark', run: 'touch marker' }], dir, { stage: 'local', label: 'verify', now, ...quiet });
  assert.equal(res.elapsedMs, 60000);
});

test('runStage treats a truthy repo as the repo slice', () => {
  const res = run({ repo: 1 }, [steps[0]]);
  assert.equal(res.narrowed, true);
  assert.equal(res.repo, true);
});

test('run_stage_reports_progress_through_callback', () => {
  const lines = [];
  const list = [
    { name: 'ok', run: 'true' },
    { name: 'lost', run: 'true', cwd: 'nowhere' },
  ];
  const res = runStage(list, process.cwd(), { stage: 'local', label: 'verify', onLine: (t) => lines.push(t), stdout: 'ignore' });
  assert.deepEqual(lines, ['\n▶ [verify] ok: true\n', '✔ ok\n', '\n▶ [verify] lost: true\n', '✖ lost failed (cwd nowhere not found)\n']);
  assert.equal(res.results[1].status, 'failed');
});

test('runSetup reports its steps through the callback', () => {
  const lines = [];
  const res = runSetup([{ run: 'exit 2' }, { run: 'true' }], process.cwd(), { onLine: (t) => lines.push(t), stdout: 'ignore' });
  assert.equal(res.ok, false);
  assert.deepEqual(lines, ['\n▶ [setup] exit 2: exit 2\n', '✖ exit 2 failed (exit 2)\n']);
});

test('runStage sends a step output to the given stdout target', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'baton-stdout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fd = openSync(join(dir, 'out.log'), 'w');
  try {
    runStage([{ name: 'noisy', run: 'echo noise' }], dir, { stage: 'local', label: 'verify', onLine: () => {}, stdout: fd });
  } finally {
    closeSync(fd);
  }
  assert.equal(readFileSync(join(dir, 'out.log'), 'utf8'), 'noise\n');
});

test('baton verify --json keeps step output off stdout', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'baton-verify-json-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('mkdir', ['.baton'], { cwd: dir });
  writeFileSync(join(dir, '.baton/config.json'), JSON.stringify({ validate: [{ name: 'noisy', run: 'echo noise' }] }));
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'verify', '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).ok, true);
  assert.match(res.stderr, /^noise$/m);
});
