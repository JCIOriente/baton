// Suggested `validate` steps for uncovered gates (docs/specs/2026-11-30-gate-policy.md, Suggestions;
// the kind gates: docs/specs/2026-12-03-kind-profiles.md).
// Pure apart from reading the repo's manifests. Imports nothing from gates.mjs, which will import
// this module.
import { applicableGates, CATCHES, GATES } from './catalog.mjs';
import { REPO_LEVEL_GATES, stepCoverage } from './deployables.mjs';
import { detectStacks, suggestSetup } from './detect.mjs';
import { libraryManifests, packageDirs } from './kinds.mjs';

/** The line `baton init` prints for a yarn classic repo. */
export const YARN_CLASSIC_NOTE = "Yarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps.";

/** The dead-code note for a Rust repo whose clippy step is already in `validate`. */
export const RUST_DEAD_CODE_TEXT = "Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.";

/** The publish note for a publishable crate whose deployable has no Rust stack in effect. */
export const RUST_PUBLISH_TEXT = "Enable the 'rust' stack for its publish step (cargo publish --dry-run).";

/** The publish note for a library with no package manifest in its path; `dirs` from `packageDirs`. */
export const LIBRARY_PATH_TEXT = (dirs) =>
  `The library's own directory isn't recorded: set deployables[0].path to it (candidates: ${dirs.length ? dirs.join(', ') : 'none found'}).`;

const YARN_CLASSIC_TEXT = "Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.";
const PACKAGE_MANAGER_TEXT = 'Record tools.package-manager first.';
const noCommandText = (gate) => `No generic command: add a step that checks ${CATCHES[gate]}, or skip it in gates.skip with a reason.`;

const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];
const RUNNERS = ['make', 'just'];
const RUST_STACKS = ['rust', 'rust-tokio-postgres'];
const TS_STACKS = ['typescript', 'javascript'];

// Each exits non-zero on an advisory at high severity or above, and only then.
const TS_AUDIT = {
  npm: 'npm audit --audit-level=high',
  pnpm: 'pnpm audit --audit-level high',
  yarn: 'yarn npm audit --all --recursive --severity high',
  bun: 'bun audit --audit-level=high',
};

/**
 * Steps and notes for `wanted`, leaving out gates already covered by `config.validate` or listed in
 * `gates.skip`. An entry of `wanted` is a gate name (a repo-level gate, or any gate with zero or
 * one deployable) or `{ gate, deployable }` (a deployable gate of one of several). `byGate` keeps
 * each gate's own suggestions for doctor's finding, keyed `<gate>` or `<gate>@<path>`: the steps
 * whose first gate it is, the first gate of a merged step that also covers it (`pointer`), or a
 * `note`.
 */
export function suggestFor(wanted, { root, config, packageManager }) {
  const existing = config.validate ?? [];
  const groups = wantedGroups(wanted, config);

  const recorded = config.tools?.['package-manager'] ?? packageManager;
  // An unrecognised recorded value (a typo) counts as none, so the note asks to record it.
  const pm = [...PACKAGE_MANAGERS, 'yarn-classic'].includes(recorded) ? recorded : null;
  const taskRunner = config.tools?.['task-runner'];
  const runner = RUNNERS.includes(taskRunner) ? taskRunner : null;

  const planned = groups.map((group) => planGroup(group, { root, config, existing, pm, runner }));
  // A stable sort keeps rust before ts within one gate, and deployables in config order.
  const position = (s) => GATES.indexOf(s.gates[0]);
  const candidates = planned.flatMap((plan, group) => plan.candidates.map((c) => ({ ...c, group }))).sort((a, b) => position(a) - position(b));

  const taken = new Set(existing.map((s) => s.name ?? s.run));
  const named = candidates.map(({ name, gates: covers, deployables, stages, run, cwd, recipe, group }) => {
    const unique = uniqueName(name, taken);
    return {
      group,
      step: {
        name: unique,
        gates: covers,
        ...(deployables && { deployables }),
        ...(stages && { stages }),
        // A scoped recipe follows the de-duplicated name, so two deployables never share one.
        run: recipe ? `${runner} ${unique}` : run,
        ...(cwd && { cwd }),
      },
    };
  });
  const steps = named.map((n) => n.step);

  const byGate = {};
  const notes = [];
  planned.forEach((plan, index) => {
    const mine = named.filter((n) => n.group === index).map((n) => n.step);
    for (const gate of GATES.filter((g) => plan.wanted.has(g))) {
      const entry = { steps: mine.filter((s) => s.gates[0] === gate) };
      const merged = mine.find((s) => s.gates.indexOf(gate) > 0);
      if (merged) entry.pointer = merged.gates[0];
      else if (!entry.steps.length) {
        entry.note = noStepText(gate, { root, pm, hasRust: plan.hasRust, library: plan.library, lintCovered: plan.covered.has('lint') });
        notes.push({ gate, text: entry.note });
      }
      // A publishable crate with no Rust stack never gets its cargo step, even beside an npm one.
      if (gate === 'publish' && plan.library?.cargo === 'publishable' && !plan.hasRust && !entry.note) {
        entry.note = RUST_PUBLISH_TEXT;
        notes.push({ gate, text: entry.note });
      }
      byGate[plan.group.deployable ? `${gate}@${plan.group.deployable.path}` : gate] = entry;
    }
  });
  return { steps, notes, byGate };
}

/**
 * The gates to suggest for, in groups that each evaluate one set of stacks and skips: the plain
 * names (read with the top-level stacks, apart from a single entry's deployable gates, which read
 * that entry's own `stacks` and `skip`), then one group per deployable with rows, in config order.
 */
function wantedGroups(wanted, config) {
  const deployables = config.deployables ?? [];
  const topSkip = config.gates?.skip ?? {};
  const topStacks = config.stacks ?? [];
  const names = wanted.filter((w) => typeof w === 'string');
  const one = deployables.length === 1 ? deployables[0] : null;
  const ownedByEntry = (g) => one !== null && !REPO_LEVEL_GATES.includes(g);
  const groups = [{ gates: names.filter((g) => !ownedByEntry(g)), stacks: topStacks, skip: topSkip, deployable: null, scoped: false }];
  if (one) {
    groups.push({
      gates: names.filter(ownedByEntry),
      stacks: one.stacks ?? topStacks,
      skip: { ...topSkip, ...one.skip },
      deployable: null,
      entry: one,
      scoped: false,
    });
  }
  for (const d of deployables) {
    const gates = wanted.filter((w) => typeof w !== 'string' && w.deployable === d.path).map((w) => w.gate);
    if (gates.length) groups.push({ gates, stacks: d.stacks ?? topStacks, skip: { ...topSkip, ...d.skip }, deployable: d, entry: d, scoped: true });
  }
  return groups;
}

/** The candidate steps of one group: today's ecosystem rules with the group's stacks in effect. */
function planGroup(group, { root, config, existing, pm, runner }) {
  const deployables = config.deployables ?? [];
  const covering = existing.filter((s) => !group.scoped || stepCoverage(s, deployables).paths.includes(group.deployable.path));
  const covered = new Set(covering.flatMap((s) => s.gates ?? []));
  const wanted = new Set(group.gates.filter((g) => !Object.hasOwn(group.skip, g) && !covered.has(g)));

  const hasRust = group.stacks.some((s) => RUST_STACKS.includes(s));
  // A scoped deployable's stacks, or a single entry's own, decide whether the TS steps apply at all.
  const hasTs = PACKAGE_MANAGERS.includes(pm) && (!(group.scoped || group.entry?.stacks) || group.stacks.some((s) => TS_STACKS.includes(s)));
  const library = libraryPublish(root, config, wanted, group.entry);
  const path = group.deployable?.path;
  const slug = path === undefined ? '' : `${path === '.' ? 'root' : path.split('/').at(-1)}-`;
  const scopeCwd = path === undefined || path === '.' ? undefined : path;
  const ctx = {
    config,
    pm,
    wanted,
    library,
    runner,
    stacks: group.stacks,
    scope: { key: group.scoped ? { deployables: [path] } : {}, cwd: scopeCwd },
  };

  const candidates = [
    ...repoWideSteps(ctx),
    ...(hasRust ? rustSteps({ ...ctx, prefix: `${slug}${hasTs ? 'rust-' : ''}` }) : []),
    ...(hasTs ? tsSteps({ ...ctx, prefix: `${slug}${hasRust ? 'ts-' : ''}` }) : []),
  ];
  return { candidates, wanted, covered, group, hasRust, library };
}

/** The `validate` skeleton for a config with no steps: every applicable gate's suggestion. */
export function suggestValidate({ root, config, packageManager }) {
  const wanted = wantedFromRows(applicableGates({ root, config }));
  return suggestFor(wanted, { root, config: { ...config, validate: [] }, packageManager }).steps;
}

/** Applicability rows as `suggestFor`'s wanted entries: a gate name, or `{ gate, deployable }`. */
export function wantedFromRows(rows) {
  return rows.map((row) => (row.deployable ? { gate: row.gate, deployable: row.deployable } : row.gate));
}

function uniqueName(name, taken) {
  let candidate = name;
  for (let n = 2; taken.has(candidate); n++) candidate = `${name}-${n}`;
  taken.add(candidate);
  return candidate;
}

function noStepText(gate, { root, pm, hasRust, library, lintCovered }) {
  if (gate === 'publish' && library?.npm === 'none' && library.cargo === 'none') return LIBRARY_PATH_TEXT(packageDirs(root));
  if (gate === 'publish' && library?.cargo === 'publishable' && !hasRust) return RUST_PUBLISH_TEXT;
  if (!pm && hasPackageJson(root)) return PACKAGE_MANAGER_TEXT;
  if (pm === 'yarn-classic') return YARN_CLASSIC_TEXT;
  // An existing step runs clippy with -D warnings, which already fails on dead code.
  if (gate === 'dead-code' && hasRust && lintCovered) return RUST_DEAD_CODE_TEXT;
  return noCommandText(gate);
}

/**
 * The library deployable's manifests and path when `publish` is wanted through `kind library`
 * (`release.publish` unset), else null. `deployable` is the entry the group evaluates, if any.
 */
function libraryPublish(root, config, wanted, deployable) {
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
  const { config, pm, wanted, prefix, library, runner, scope, stacks } = ctx;
  const tools = config.tools ?? {};
  const R = (name) => recipe(name, ctx, `${pm} run ${name}`);
  const steps = [];
  const add = (base, gates, run, stages, cwd = scope.cwd) => steps.push({ name: `${prefix}${base}`, gates, ...scope.key, run, stages, cwd });
  // A recipe runs from the root; a fallback or a fixed command runs in the deployable.
  const addRecipe = (base, gates, run, stages) => {
    add(base, gates, run, stages, runner ? null : scope.cwd);
    if (runner && scope.key.deployables) steps.at(-1).recipe = true;
  };
  // knip checks unused files, exports and dependencies in one command: the merge rule.
  const knip = wanted.has('dead-code') && [undefined, 'knip'].includes(tools['ts-dead-code']);

  if (wanted.has('install')) add('install', ['install'], suggestSetup({ packageManager: pm })[0].run);
  // Biome checks format and lint in one command, so one step covers both when both are wanted.
  if (tools['ts-format'] === 'biome' && tools['ts-lint'] === 'biome' && wanted.has('format') && wanted.has('lint')) {
    addRecipe('lint', ['format', 'lint'], R('lint'));
  } else {
    if (wanted.has('format')) addRecipe('format', ['format'], R('format'));
    if (wanted.has('lint')) addRecipe('lint', ['lint'], R('lint'));
  }
  if (wanted.has('types') && stacks.includes('typescript')) addRecipe('types', ['types'], R('types'));
  if (knip) addRecipe('dead-code', knipGates(wanted), R('dead-code'));
  else if (wanted.has('unused-deps')) addRecipe('unused-deps', ['unused-deps'], R('unused-deps'));
  if (wanted.has('audit')) add('audit', ['audit'], TS_AUDIT[pm]);
  if (wanted.has('unit-tests')) addRecipe('tests', testGates(wanted), R('tests'));
  if (wanted.has('build')) addRecipe('build', ['build'], R('build'));
  if (wanted.has('e2e')) addRecipe('e2e', ['e2e'], R('e2e'), [config.ci?.enabled === false ? 'local' : 'ci']);
  if (wanted.has('publish') && config.release?.publish?.includes('npm')) add('pack', ['publish'], 'npm pack --dry-run');
  if (library?.npm === 'publishable') add('pack', ['publish'], 'npm pack --dry-run', undefined, libraryCwd(library));
  return steps;
}

function rustSteps(ctx) {
  const { config, wanted, prefix, library, runner, scope } = ctx;
  const R = (name, cargo) => recipe(name, ctx, cargo);
  const steps = [];
  const add = (base, gates, run, cwd = scope.cwd) => steps.push({ name: `${prefix}${base}`, gates, ...scope.key, run, cwd });
  // A recipe runs from the root; a fallback or a fixed command runs in the deployable.
  const addRecipe = (base, gates, run) => {
    add(base, gates, run, runner ? null : scope.cwd);
    if (runner && scope.key.deployables) steps.at(-1).recipe = true;
  };

  if (wanted.has('install')) add('install', ['install'], 'cargo fetch --locked');
  if (wanted.has('format')) addRecipe('format', ['format'], R('format', 'cargo fmt --all -- --check'));
  // Clippy runs the compiler, so it also covers types and, with -D warnings, dead-code.
  if (wanted.has('lint')) {
    const covers = ['lint', 'types', 'dead-code'].filter((g) => wanted.has(g));
    addRecipe('lint', covers, R('lint', 'cargo clippy --all-targets --all-features -- -D warnings'));
  } else if (wanted.has('types')) {
    addRecipe('types', ['types'], R('types', 'cargo check --all-targets --all-features --locked'));
  }
  if (wanted.has('unused-deps')) addRecipe('unused-deps', ['unused-deps'], R('unused-deps', 'cargo machete'));
  if (wanted.has('audit')) add('audit', ['audit'], config.tools?.['rust-audit'] === 'cargo-audit' ? 'cargo audit' : 'cargo deny check advisories');
  if (wanted.has('unit-tests')) addRecipe('tests', testGates(wanted), R('tests', 'cargo test --workspace'));
  if (wanted.has('build')) addRecipe('build', ['build'], R('build', 'cargo build --locked'));
  if (wanted.has('publish') && config.release?.publish?.includes('crates')) add('package', ['publish'], 'cargo publish --dry-run');
  if (library?.cargo === 'publishable') add('package', ['publish'], 'cargo publish --dry-run', libraryCwd(library));
  return steps;
}
