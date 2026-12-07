import { STATIC_GATES } from './catalog.mjs';
import { stepCoverage } from './deployables.mjs';
import { detectStacks } from './detect.mjs';
import { suggestFor, wantedFromRows } from './suggest.mjs';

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
  const deployables = config.deployables ?? [];
  const raw = config.validate ?? [];
  const steps = raw.map(normalizeStep);
  // gates.skip covers the repo and every deployable; an entry's skip adds to it for its own rows
  // (and, as the only entry, for the repo's rows too).
  const skipFor = (deployable) => {
    const entry = deployable === undefined ? (deployables.length === 1 ? deployables[0] : undefined) : deployables.find((d) => d.path === deployable);
    return { ...config.gates?.skip, ...entry?.skip };
  };
  const isCovered = ({ gate, deployable }) =>
    steps.some((s, i) => s.gates.includes(gate) && (deployable === undefined || stepCoverage(raw[i], deployables).paths.includes(deployable)));
  const isSkipped = ({ gate, deployable }) => Object.hasOwn(skipFor(deployable), gate);
  const gaps = applicable.filter((row) => !isCovered(row) && !isSkipped(row));
  const findings = [];
  if (gaps.length) {
    const { packageManager } = detectStacks(root);
    const wanted = wantedFromRows(gaps);
    const { byGate } = suggestFor(wanted, { root, config, packageManager });
    for (const { gate, why, deployable } of gaps) {
      const message =
        deployable === undefined
          ? `gate '${gate}' applies (${why}) but no step covers it and gates.skip doesn't list it${suggestion(byGate[gate])}`
          : `gate '${gate}' applies to deployable '${deployable}' (${why}) but no step covers it there and no skip lists it${suggestion(byGate[`${gate}@${deployable}`])}`;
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
  const parts = entry.steps.map((s) => JSON.stringify(s));
  if (entry.pointer) parts.push(`the step for gate '${entry.pointer}' covers it.`);
  return `${parts.length ? `. Suggested: ${parts.join('; ')}` : ''}${entry.note ? `. ${entry.note}` : ''}`;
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
