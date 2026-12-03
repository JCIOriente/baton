// Suggested `validate` steps for uncovered gates (docs/specs/2026-11-30-gate-policy.md, Suggestions;
// the kind gates: docs/specs/2026-12-03-kind-profiles.md).
// Pure apart from reading the repo's manifests. Imports nothing from gates.mjs, which will import
// this module.
import { applicableGates, CATCHES, GATES } from './catalog.mjs';
import { detectStacks, suggestSetup } from './detect.mjs';
import { libraryManifests, packageDirs } from './kinds.mjs';

/** The line `baton init` prints for a yarn classic repo. */
export const YARN_CLASSIC_NOTE = "Yarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps.";

/** The dead-code note for a Rust repo whose clippy step is already in `validate`. */
export const RUST_DEAD_CODE_TEXT = "Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.";

/** The publish note for a library with no package manifest in its path; `dirs` from `packageDirs`. */
export const LIBRARY_PATH_TEXT = (dirs) =>
  `The library's own directory isn't recorded: set deployables[0].path to it (candidates: ${dirs.length ? dirs.join(', ') : 'none found'}).`;

const YARN_CLASSIC_TEXT = "Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.";
const PACKAGE_MANAGER_TEXT = 'Record tools.package-manager first.';
const noCommandText = (gate) => `No generic command: add a step that checks ${CATCHES[gate]}, or skip it in gates.skip with a reason.`;

const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];
const RUNNERS = ['make', 'just'];
const RUST_STACKS = ['rust', 'rust-tokio-postgres'];

// Each exits non-zero on an advisory at high severity or above, and only then.
const TS_AUDIT = {
  npm: 'npm audit --audit-level=high',
  pnpm: 'pnpm audit --audit-level high',
  yarn: 'yarn npm audit --all --recursive --severity high',
  bun: 'bun audit --audit-level=high',
};

/**
 * Steps and notes for `gates`, leaving out gates already covered by `config.validate` or listed in
 * `gates.skip`. `byGate` keeps each gate's own suggestions for doctor's finding: the steps whose
 * first gate it is, the first gate of a merged step that also covers it (`pointer`), or a `note`.
 */
export function suggestFor(gates, { root, config, packageManager }) {
  const skip = config.gates?.skip ?? {};
  const existing = config.validate ?? [];
  const covered = new Set(existing.flatMap((s) => s.gates ?? []));
  const wanted = new Set(gates.filter((g) => !Object.hasOwn(skip, g) && !covered.has(g)));

  const recorded = config.tools?.['package-manager'] ?? packageManager;
  // An unrecognised recorded value (a typo) counts as none, so the note asks to record it.
  const pm = [...PACKAGE_MANAGERS, 'yarn-classic'].includes(recorded) ? recorded : null;
  const hasTs = PACKAGE_MANAGERS.includes(pm);
  const hasRust = (config.stacks ?? []).some((s) => RUST_STACKS.includes(s));
  const taskRunner = config.tools?.['task-runner'];
  const library = libraryPublish(root, config, wanted);
  const ctx = { config, pm, wanted, library, runner: RUNNERS.includes(taskRunner) ? taskRunner : null };

  // A stable sort keeps rust before ts within one gate.
  const candidates = [
    ...repoWideSteps(ctx),
    ...(hasRust ? rustSteps({ ...ctx, prefix: hasTs ? 'rust-' : '' }) : []),
    ...(hasTs ? tsSteps({ ...ctx, prefix: hasRust ? 'ts-' : '' }) : []),
  ];
  const position = (s) => GATES.indexOf(s.gates[0]);
  candidates.sort((a, b) => position(a) - position(b));

  const taken = new Set(existing.map((s) => s.name ?? s.run));
  const steps = candidates.map(({ name, gates: covers, stages, run, cwd }) => ({
    name: uniqueName(name, taken),
    gates: covers,
    ...(stages && { stages }),
    run,
    ...(cwd && { cwd }),
  }));

  const byGate = {};
  const notes = [];
  for (const gate of GATES.filter((g) => wanted.has(g))) {
    const entry = { steps: steps.filter((s) => s.gates[0] === gate) };
    const merged = steps.find((s) => s.gates.indexOf(gate) > 0);
    if (merged) entry.pointer = merged.gates[0];
    else if (!entry.steps.length) {
      entry.note = noStepText(gate, { root, pm, hasRust, library, lintCovered: covered.has('lint') });
      notes.push({ gate, text: entry.note });
    }
    byGate[gate] = entry;
  }
  return { steps, notes, byGate };
}

/** The `validate` skeleton for a config with no steps: every applicable gate's suggestion. */
export function suggestValidate({ root, config, packageManager }) {
  const gates = applicableGates({ root, config }).map((g) => g.gate);
  return suggestFor(gates, { root, config: { ...config, validate: [] }, packageManager }).steps;
}

function uniqueName(name, taken) {
  let candidate = name;
  for (let n = 2; taken.has(candidate); n++) candidate = `${name}-${n}`;
  taken.add(candidate);
  return candidate;
}

function noStepText(gate, { root, pm, hasRust, library, lintCovered }) {
  if (gate === 'publish' && library?.npm === 'none' && library.cargo === 'none') return LIBRARY_PATH_TEXT(packageDirs(root));
  if (!pm && hasPackageJson(root)) return PACKAGE_MANAGER_TEXT;
  if (pm === 'yarn-classic') return YARN_CLASSIC_TEXT;
  // An existing step runs clippy with -D warnings, which already fails on dead code.
  if (gate === 'dead-code' && hasRust && lintCovered) return RUST_DEAD_CODE_TEXT;
  return noCommandText(gate);
}

/**
 * The library deployable's manifests and path when `publish` is wanted through `kind library`
 * (`release.publish` unset), else null.
 */
function libraryPublish(root, config, wanted) {
  const deployable = config.deployables?.[0];
  if (!wanted.has('publish') || deployable?.kind !== 'library' || config.release?.publish?.length > 0) return null;
  return { path: deployable.path, ...libraryManifests(root, deployable.path) };
}

/** A library step's `cwd`: its path, unless that is the repo root. */
const libraryCwd = (library) => (library.path === '.' ? undefined : library.path);

/** A package.json at the root or one level down, found by detectStacks' manifest search. */
function hasPackageJson(root) {
  return detectStacks(root).stacks.some((s) => s === 'javascript' || s === 'typescript');
}

function repoWideSteps({ config, wanted }) {
  const remote = config.git?.remote ?? 'origin';
  const baseBranch = config.git?.baseBranch ?? 'main';
  const steps = [];
  if (wanted.has('secrets')) {
    // Scans only this branch's commits. Requires gitleaks >= 8.19 on PATH.
    steps.push({ name: 'secrets', gates: ['secrets'], run: `gitleaks git --no-banner --redact --log-opts="${remote}/${baseBranch}..HEAD"` });
  }
  if (wanted.has('structure')) steps.push({ name: 'structure', gates: ['structure'], run: 'baton structure' });
  return steps;
}

/**
 * `R(name)`: `make <name>` or `just <name>`, else `fallback`. Under a runner, a repo with both
 * ecosystems calls the prefixed recipe (`just rust-format`), since one recipe can't be both.
 */
function recipe(name, { runner, prefix }, fallback) {
  return runner ? `${runner} ${prefix}${name}` : fallback;
}

/** The tests step adds `integration-tests` once that gate applies (spec 4). */
const testGates = (wanted) => ['unit-tests', 'integration-tests'].filter((g) => wanted.has(g));

const knipGates = (wanted) => ['dead-code', 'unused-deps'].filter((g) => wanted.has(g));

function tsSteps(ctx) {
  const { config, pm, wanted, prefix, library } = ctx;
  const tools = config.tools ?? {};
  const R = (name) => recipe(name, ctx, `${pm} run ${name}`);
  const steps = [];
  const add = (base, gates, run, stages, cwd) => steps.push({ name: `${prefix}${base}`, gates, run, stages, cwd });
  // knip checks unused files, exports and dependencies in one command: the merge rule.
  const knip = wanted.has('dead-code') && [undefined, 'knip'].includes(tools['ts-dead-code']);

  if (wanted.has('install')) add('install', ['install'], suggestSetup({ packageManager: pm })[0].run);
  // Biome checks format and lint in one command, so one step covers both when both are wanted.
  if (tools['ts-format'] === 'biome' && tools['ts-lint'] === 'biome' && wanted.has('format') && wanted.has('lint')) {
    add('lint', ['format', 'lint'], R('lint'));
  } else {
    if (wanted.has('format')) add('format', ['format'], R('format'));
    if (wanted.has('lint')) add('lint', ['lint'], R('lint'));
  }
  if (wanted.has('types') && (config.stacks ?? []).includes('typescript')) add('types', ['types'], R('types'));
  if (knip) add('dead-code', knipGates(wanted), R('dead-code'));
  else if (wanted.has('unused-deps')) add('unused-deps', ['unused-deps'], R('unused-deps'));
  if (wanted.has('audit')) add('audit', ['audit'], TS_AUDIT[pm]);
  if (wanted.has('unit-tests')) add('tests', testGates(wanted), R('tests'));
  if (wanted.has('build')) add('build', ['build'], R('build'));
  if (wanted.has('e2e')) add('e2e', ['e2e'], R('e2e'), [config.ci?.enabled === false ? 'local' : 'ci']);
  if (wanted.has('publish') && config.release?.publish?.includes('npm')) add('pack', ['publish'], 'npm pack --dry-run');
  if (library?.npm === 'publishable') add('pack', ['publish'], 'npm pack --dry-run', undefined, libraryCwd(library));
  return steps;
}

function rustSteps(ctx) {
  const { config, wanted, prefix, library } = ctx;
  const R = (name, cargo) => recipe(name, ctx, cargo);
  const steps = [];
  const add = (base, gates, run, cwd) => steps.push({ name: `${prefix}${base}`, gates, run, cwd });

  if (wanted.has('install')) add('install', ['install'], 'cargo fetch --locked');
  if (wanted.has('format')) add('format', ['format'], R('format', 'cargo fmt --all -- --check'));
  // Clippy runs the compiler, so it also covers types and, with -D warnings, dead-code.
  if (wanted.has('lint')) {
    const covers = ['lint', 'types', 'dead-code'].filter((g) => wanted.has(g));
    add('lint', covers, R('lint', 'cargo clippy --all-targets --all-features -- -D warnings'));
  } else if (wanted.has('types')) {
    add('types', ['types'], R('types', 'cargo check --all-targets --all-features --locked'));
  }
  if (wanted.has('unused-deps')) add('unused-deps', ['unused-deps'], R('unused-deps', 'cargo machete'));
  if (wanted.has('audit')) add('audit', ['audit'], config.tools?.['rust-audit'] === 'cargo-audit' ? 'cargo audit' : 'cargo deny check advisories');
  if (wanted.has('unit-tests')) add('tests', testGates(wanted), R('tests', 'cargo test --workspace'));
  if (wanted.has('build')) add('build', ['build'], R('build', 'cargo build --locked'));
  if (wanted.has('publish') && config.release?.publish?.includes('crates')) add('package', ['publish'], 'cargo publish --dry-run');
  if (library?.cargo === 'publishable') add('package', ['publish'], 'cargo publish --dry-run', libraryCwd(library));
  return steps;
}
