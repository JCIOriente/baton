// Running configured steps: `setup` (every step blocks) and the validate stages (`verify`, `start`'s
// baseline, `done`), which run advisory steps and report per gate.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stepCoverage } from './deployables.mjs';
import { normalizeStep } from './gates.mjs';
import { BatonError, runShell } from './util.mjs';

/**
 * Run one step, reporting its progress lines through `onLine`; the step's own stdout goes to `stdout`
 * (a spawn stdio value). Returns its exit code; a missing `cwd` fails the step.
 */
function runStep(step, top, label, { onLine, stdout }) {
  onLine(`\n▶ [${label}] ${step.name}: ${step.run}\n`);
  const cwd = step.cwd ? join(top, step.cwd) : top;
  if (!existsSync(cwd)) {
    onLine(`✖ ${step.name} failed (cwd ${step.cwd} not found)\n`);
    return null;
  }
  const code = runShell(step.run, { cwd, stdout });
  if (code !== 0) onLine(`✖ ${step.name} failed (exit ${code})\n`);
  else onLine(`✔ ${step.name}\n`);
  return code;
}

/** Run `setup` steps ({ name, run, cwd? }) in order, stopping at the first failure. Progress goes to `onLine`, step output to `stdout` (see runStep). */
export function runSetup(steps, top, report) {
  const results = [];
  for (const step of steps) {
    const name = step.name ?? step.run;
    const code = runStep({ ...step, name }, top, 'setup', report);
    results.push({ name, run: step.run, code });
    if (code !== 0) return { ok: false, results };
  }
  return { ok: true, results };
}

/**
 * Run the validate steps of one stage in config order. A failing blocking step stops the run and
 * marks the rest `not-run`; a failing advisory step is reported and the run goes on.
 * `deployable` (a path) keeps the deployable steps covering it, `repo` the repo steps; `only` then
 * keeps the steps named `only` or covering gate `only`. An empty selection throws a BatonError
 * listing the stage's steps. `skip` is `gates.skip`, `deployables` is `config.deployables ?? []`,
 * `now` is the clock (read at call time); `onLine` and `stdout` are the reporter of runStep.
 */
export function runStage(steps, top, { stage, only, label, skip, deployable, repo, deployables = [], now = () => Date.now(), onLine, stdout }) {
  const repoSlice = Boolean(repo);
  if (deployable !== undefined && repoSlice) throw new BatonError("--deployable and --repo can't be used together");
  if (deployable !== undefined && !deployables.some((d) => d.path === deployable)) {
    const recorded = deployables.map((d) => d.path).join(', ') || 'none';
    throw new BatonError(`No deployable '${deployable}' (recorded: ${recorded})`);
  }
  const start = now();
  const all = steps.map(normalizeStep);
  const inStage = all.filter((s) => s.stages.includes(stage));
  const sliced = deployable !== undefined || repoSlice;
  const inSlice = inStage.filter((s) => {
    if (!sliced) return true;
    const { paths, repoStep } = stepCoverage(steps[all.indexOf(s)], deployables);
    return deployable !== undefined ? !repoStep && paths.includes(deployable) : repoStep;
  });
  const selected = only === undefined ? inSlice : inSlice.filter((s) => s.name === only || s.gates.includes(only));
  if (!selected.length && (only !== undefined || sliced)) {
    const names = inStage.map((s) => s.name).join(', ') || '(none)';
    const who = deployable !== undefined ? `deployable '${deployable}'` : 'the repo steps';
    let message = `No step or gate named '${only}' in stage '${stage}'`;
    if (sliced) {
      if (only !== undefined) message += ` for ${who}`;
      else message = deployable !== undefined ? `No steps for deployable '${deployable}' in stage '${stage}'` : `No repo steps in stage '${stage}'`;
    }
    throw new BatonError(message, { hint: `Steps in stage '${stage}': ${names}.` });
  }
  const results = [];
  let stopped = false;
  for (const s of selected) {
    const entry = { name: s.name, run: s.run, gates: s.gates, blocking: s.blocking, ...(s.reason !== undefined && { reason: s.reason }) };
    if (stopped) {
      results.push({ ...entry, status: 'not-run', code: null });
      continue;
    }
    const code = runStep(s, top, label, { onLine, stdout });
    results.push({ ...entry, status: code === 0 ? 'passed' : 'failed', code });
    if (code !== 0 && s.blocking) stopped = true;
  }
  return {
    ok: !stopped,
    stage,
    narrowed: only !== undefined || sliced,
    ...(only !== undefined && { only }),
    ...(deployable !== undefined && { deployable }),
    ...(repoSlice && { repo: true }),
    elapsedMs: now() - start,
    results,
    notInStage: all.filter((s) => !s.stages.includes(stage)).map((s) => ({ name: s.name, run: s.run, stages: s.stages })),
    skipped: Object.entries(skip ?? {}).map(([gate, reason]) => ({ gate, reason })),
    deployableSkips: deployables.flatMap((d) => Object.entries(d.skip ?? {}).map(([gate, reason]) => ({ path: d.path, gate, reason }))),
  };
}

/** The `--json` shape of a RunResult, without the fields kept for the summary and the PR body. */
export function stageJson(res) {
  return {
    ok: res.ok,
    stage: res.stage,
    narrowed: res.narrowed,
    results: res.results.map(({ name, run, gates, blocking, status, code }) => ({ name, run, gates, blocking, status, code })),
    notInStage: res.notInStage.map(({ name, stages }) => ({ name, stages })),
    skipped: res.skipped,
  };
}

/** The summary `verify` prints after the step lines. */
export function formatSummary(res) {
  if (!res.results.length) return `No validation steps in stage '${res.stage}'.`;
  const count = (fn) => res.results.filter(fn).length;
  const counts = [`${count((r) => r.status === 'passed')} passed`];
  const failed = count((r) => r.status === 'failed' && r.blocking);
  const advisory = count((r) => r.status === 'failed' && !r.blocking);
  const notRun = count((r) => r.status === 'not-run');
  if (failed) counts.push(`${failed} failed`);
  if (advisory) counts.push(`${advisory} advisory failed`);
  if (notRun) counts.push(`${notRun} not run`);

  const lines = [`verify (${res.stage}): ${counts.join(', ')}`];
  for (const r of res.results) {
    const gates = `[${r.gates.length ? r.gates.join(', ') : 'no gate'}]`;
    if (r.status === 'not-run') lines.push(`  · ${r.name} not run`);
    else if (r.status === 'passed') lines.push(`  ✔ ${r.name} ${gates}`);
    else if (r.blocking) lines.push(`  ✖ ${r.name} ${gates}`);
    else lines.push(`  ✖ ${r.name} ${gates} advisory: ${r.reason}`);
  }
  if (res.notInStage.length) lines.push(`not in this stage: ${res.notInStage.map((s) => `${s.name} (${s.stages.join(', ')})`).join(', ')}`);
  const skips = [...res.skipped.map((s) => `${s.gate} (${s.reason})`), ...(res.deployableSkips ?? []).map((s) => `${s.gate} (${s.path}: ${s.reason})`)];
  if (skips.length) lines.push(`skipped gates: ${skips.join(', ')}`);
  if (res.narrowed) {
    const flags = [res.deployable !== undefined && `--deployable ${res.deployable}`, res.repo && '--repo', res.only !== undefined && `--only ${res.only}`];
    lines.push(`Narrowed run (${flags.filter(Boolean).join(' ')}): not a gate run.`);
  }
  return lines.join('\n');
}

/** The line to print when a full run took longer than `verify.maxMinutes`, else null. */
export function timeTriggerLine(res, maxMinutes) {
  if (maxMinutes === undefined || res.narrowed || res.results.some((r) => r.status === 'not-run')) return null;
  if (res.elapsedMs <= maxMinutes * 60000) return null;
  const minutes = (res.elapsedMs / 60000).toFixed(1);
  return `verify took ${minutes} min, over verify.maxMinutes (${maxMinutes}): split the gate (stacks/common.md, Size and structure): static checks and tests in separate steps, per-deployable runs with --repo and --deployable, CI jobs in parallel (templates/ci.yml).`;
}
