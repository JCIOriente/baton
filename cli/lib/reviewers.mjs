// Reviewer briefs (reviewers/<name>.md). The general ones always run; the rest follow the stacks.
export const GENERAL_REVIEWERS = ['code-quality', 'security', 'tests', 'silent-failures'];
export const STACK_REVIEWERS = {
  typescript: ['typescript', 'types'],
  javascript: ['typescript'],
  node: ['typescript'],
  react: ['react', 'typescript'],
  rust: ['rust', 'types'],
  'rust-tokio-postgres': ['rust', 'postgres'],
  postgres: ['postgres'],
};

// Files that belong to each stack. Used to skip stack reviewers a diff doesn't touch.
const JS_FILES = [/\.[cm]?[jt]sx?$/, /(^|\/)package\.json$/, /(^|\/)tsconfig[^/]*\.json$/];
const RUST_FILES = [/\.rs$/, /(^|\/)Cargo\.(toml|lock)$/];
export const STACK_PATHS = {
  typescript: JS_FILES,
  javascript: JS_FILES,
  node: JS_FILES,
  react: JS_FILES,
  rust: RUST_FILES,
  'rust-tokio-postgres': RUST_FILES,
  // SQL often lives inside Rust code, so Rust changes also get the Postgres review.
  postgres: [/\.sql$/, /(^|\/)migrations\//, /\.rs$/],
};
// Files no stack reviewer needs to see (docs, images, repo metadata).
const NEUTRAL_FILES = /\.(md|mdx|txt|png|jpe?g|gif|svg|webp|ico)$|(^|\/)(LICENSE|NOTICE|\.gitignore|\.gitattributes)$/;
// Changes to the workflow itself (config, agent setup, CI) never reduce review.
const WORKFLOW_FILES = /(^|\/)(\.baton|\.claude|\.github)\//;
// SQL written inside application code (strings in .ts/.rs files) still needs the Postgres review.
const SQL_IN_CODE = /\b(SELECT\b[\s\S]{0,300}?\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|POLICY)|ALTER\s+TABLE)\b/i;

/**
 * Reviewer briefs to dispatch, spec compliance first. Without `changedFiles` every reviewer for
 * the enabled stacks runs (the default). With it, a stack reviewer is skipped only when the diff
 * provably doesn't touch its stack: no file of that stack, no unclassified file, no change to
 * the workflow files and, for Postgres, no SQL in the diff text.
 */
export function reviewersFor(config, changedFiles, diffText = '') {
  const names = new Set(GENERAL_REVIEWERS);
  const unknown = changedFiles?.some((f) => !NEUTRAL_FILES.test(f) && !config.stacks.some((s) => STACK_PATHS[s]?.some((re) => re.test(f))));
  const all = !changedFiles || unknown || changedFiles.some((f) => WORKFLOW_FILES.test(f));
  for (const s of config.stacks) {
    const touched = all || changedFiles.some((f) => STACK_PATHS[s]?.some((re) => re.test(f)) ?? true) || (s === 'postgres' && SQL_IN_CODE.test(diffText));
    if (touched) for (const r of STACK_REVIEWERS[s] ?? []) names.add(r);
  }
  return ['spec-compliance', ...names];
}

/** Changed files each stack reviewer should focus on (all changed files for general reviewers). */
export function reviewerFocus(config, name, changedFiles) {
  const stacks = config.stacks.filter((s) => (STACK_REVIEWERS[s] ?? []).includes(name));
  if (!changedFiles || !stacks.length) return changedFiles;
  const mine = changedFiles.filter((f) => stacks.some((s) => STACK_PATHS[s]?.some((re) => re.test(f))));
  return mine.length ? mine : changedFiles;
}

/**
 * The reviewers to dispatch for a branch, each with the files it should focus on, and the ones
 * skipped. `diff` is the branch's changes ({ files, text }) or undefined when git can't tell;
 * the selection is scoped to it unless `all` or review.scopeToDiff is off.
 */
export function selectReviewers(config, diff, { all }) {
  const scoped = config.review.scopeToDiff && !all && diff;
  const names = reviewersFor(config, scoped ? diff.files : undefined, scoped ? diff.text : '');
  const skipped = reviewersFor(config).filter((r) => !names.includes(r));
  const selected = names.map((name) => ({ name, focus: diff ? reviewerFocus(config, name, diff.files) : undefined }));
  return { selected, skipped };
}
