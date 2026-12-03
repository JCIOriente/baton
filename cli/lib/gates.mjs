import { STATIC_GATES } from './catalog.mjs';
import { detectStacks } from './detect.mjs';
import { suggestFor } from './suggest.mjs';

export { applicableGates, GATES, NEVER_ADVISORY, STATIC_GATES } from './catalog.mjs';
export { suggestValidate, YARN_CLASSIC_NOTE } from './suggest.mjs';

export const STAGES = Object.freeze(['commit', 'local', 'ci']);
export const DEFAULT_STAGES = Object.freeze(['local', 'ci']);

/** Fill a validate step's defaults. */
export function normalizeStep(step) {
  const out = {
    name: step.name ?? step.run,
    run: step.run,
    ...(step.cwd !== undefined && { cwd: step.cwd }),
    gates: step.gates ? [...step.gates] : [],
    stages: step.stages ? [...step.stages] : [...DEFAULT_STAGES],
    blocking: step.blocking ?? true,
  };
  if (step.reason !== undefined) out.reason = step.reason;
  return out;
}

/**
 * Doctor findings: applicable gates nobody covers or skips, each with its suggestion; steps that
 * cover no gate; and steps that run only in stage ci while CI is disabled. `root` is the repo the
 * suggestions read (manifests, the detected package manager).
 */
export function coverageFindings(config, applicable, root) {
  const steps = (config.validate ?? []).map(normalizeStep);
  const covered = new Set(steps.flatMap((s) => s.gates));
  const skipped = config.gates?.skip ?? {};
  const gaps = applicable.filter(({ gate }) => !covered.has(gate) && !Object.hasOwn(skipped, gate));
  const findings = [];
  if (gaps.length) {
    const { packageManager } = detectStacks(root);
    const wanted = gaps.map((g) => g.gate);
    const { byGate } = suggestFor(wanted, { root, config, packageManager });
    for (const { gate, why } of gaps) {
      const message = `gate '${gate}' applies (${why}) but no step covers it and gates.skip doesn't list it${suggestion(byGate[gate])}`;
      findings.push({ kind: 'gates', message });
    }
  }
  for (const s of steps) if (!s.gates.length) findings.push({ kind: 'gates', message: `step '${s.name}' covers no gate` });
  if (config.ci?.enabled === false) {
    for (const s of steps.filter((st) => st.stages.length === 1 && st.stages[0] === 'ci')) {
      findings.push({ kind: 'gates', message: `step '${s.name}' runs only in stage ci, but ci.enabled is false, so it never runs` });
    }
  }
  return findings;
}

/** The suffix of an uncovered-gate finding: its steps, then a pointer to a merged step, or a note. */
function suggestion(entry) {
  if (!entry) return '';
  if (entry.note) return `. ${entry.note}`;
  const parts = entry.steps.map((s) => JSON.stringify(s));
  if (entry.pointer) parts.push(`the step for gate '${entry.pointer}' covers it.`);
  return parts.length ? `. Suggested: ${parts.join('; ')}` : '';
}

/** Doctor findings: a step with static gates that runs after a step with non-static gates. */
export function orderFindings(steps) {
  const findings = [];
  steps.forEach((s, i) => {
    const mine = s.gates.filter((g) => STATIC_GATES.has(g));
    if (!mine.length) return;
    const earlier = steps.slice(0, i).find((e) => e.gates.some((g) => !STATIC_GATES.has(g)));
    if (!earlier) return;
    const theirs = earlier.gates.filter((g) => !STATIC_GATES.has(g));
    findings.push({
      kind: 'gates',
      message: `step '${s.name}' runs ${mine.join(', ')} after '${earlier.name}' (${theirs.join(', ')})`,
    });
  });
  return findings;
}
