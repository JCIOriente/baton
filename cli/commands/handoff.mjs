import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import { aheadBehind, currentTop, issueFromBranch, showFile, unpushedCount } from '../lib/git.mjs';
import {
  groupBySpec,
  HANDOFF_TEMPLATE_PATH,
  leaveAloneCandidates,
  linkPullRequests,
  normalizeSpecPath,
  openStatusItems,
  parseSpecRef,
  renderHandoff,
} from '../lib/handoff.mjs';
import { fromGithub, getProvider } from '../lib/providers/github.mjs';
import { BatonError } from '../lib/util.mjs';
import { worktreeRows } from '../lib/worktrees.mjs';
import { opts, print, requireConfig, summarize } from './shared.mjs';

const GITHUB_LIST_LIMIT = 1000;

/**
 * `handoff`: the next session's prompt (or, with --json, its facts) from one issue list, one PR
 * list and local git state. Reads only: git takes no optional locks, so not even the index changes.
 */
export function handoff(argv) {
  process.env.GIT_OPTIONAL_LOCKS = '0';
  const { values } = opts(argv, { spec: { type: 'string' } });
  const { root, config } = requireConfig();
  const unitSpec = values.spec === undefined ? null : canonicalSpec(values.spec);
  const provider = getProvider(config, root);
  const github = (what, lookup) => fromGithub(lookup, { what, hint: 'Install gh and run `gh auth login`, then retry.' });
  const { issues, prs } = github('tasks and PRs', () => ({
    issues: provider.list({ limit: GITHUB_LIST_LIMIT }),
    prs: provider.listPullRequests({ limit: GITHUB_LIST_LIMIT }),
  }));
  const truncated = issues.length >= GITHUB_LIST_LIMIT || prs.length >= GITHUB_LIST_LIMIT;
  if (truncated) process.stderr.write(`warning: GitHub returned ${GITHUB_LIST_LIMIT} open issues or PRs, the most read; more exist and are left out.\n`);

  const rows = issues.map((t) => ({ ...summarize(t, config.tasks.labels), body: t.body }));
  const tasks = rows.filter((t) => t.status !== 'triage');
  const status = (pr) => github('PR status', () => provider.pullRequestStatus(pr));
  const linked = linkPullRequests(tasks, prs, (branch) => issueFromBranch(config, branch), status);
  const groups = groupBySpec(linked.tasks, unitSpec).map((g) => ({
    spec: g.spec,
    tasks: g.tasks.map((t) => ({ number: t.number, title: t.title, status: t.status, assignees: t.assignees, pr: t.pr })),
    openStatusItems: g.spec === null ? null : openStatusItems(readSpec(config, g.spec)),
  }));
  let unit = null;
  if (unitSpec !== null) {
    // groupBySpec puts the unit's group first, even with no tasks.
    const [group] = groups;
    const found = group.openStatusItems !== null;
    if (!found && !group.tasks.length)
      throw new BatonError(`No spec ${unitSpec} on ${config.git.remote}/${config.git.baseBranch} or in the working tree, and no open task names it`);
    unit = { spec: unitSpec, found };
  }
  const worktrees = worktreeRows(root, config).map((w) => ({ ...w, unpushed: w.stale || w.branch === null ? null : unpushedCount(w.path) }));
  const sync = aheadBehind(root, config.git.remote, config.git.baseBranch);
  const facts = {
    schemaVersion: 1,
    unit,
    groups,
    prsWithoutTask: linked.prsWithoutTask,
    worktrees,
    base: { branch: config.git.baseBranch, remote: config.git.remote, ahead: sync?.ahead ?? null, behind: sync?.behind ?? null, tracking: sync !== null },
    leaveAloneCandidates: null,
    triageCount: rows.length - tasks.length,
    truncated,
  };
  facts.leaveAloneCandidates = leaveAloneCandidates(facts);
  if (values.json) return print(facts);
  print(renderHandoff(readFileSync(HANDOFF_TEMPLATE_PATH, 'utf8'), facts, config.project ?? basename(root)));
}

/**
 * A repo-relative spec's text from `<remote>/<baseBranch>`, else from the current checkout; null
 * when neither has it. Paths come from issue bodies, so one that leaves the checkout is not read.
 */
function readSpec(config, path) {
  const top = currentTop();
  const fromBase = showFile(top, `${config.git.remote}/${config.git.baseBranch}`, path);
  if (fromBase !== null) return fromBase;
  const file = resolve(top, path);
  return file.startsWith(top + sep) && statSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : null;
}

/**
 * `--spec` as the repo-relative path task bodies use, so any spelling of the same file finds its
 * tasks: resolved against the checkout (with the disk's own case when the file is there), POSIX
 * separators. Throws for a path outside the checkout or not in the `Spec:` line's form.
 */
function canonicalSpec(value) {
  const spec = normalizeSpecPath(value);
  if (!spec) throw new BatonError('--spec needs a path');
  const top = realpathSync.native(currentTop());
  const file = resolve(top, spec);
  const onDisk = existsSync(file) ? realpathSync.native(file) : file;
  const rel = relative(top, onDisk);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new BatonError(`--spec ${value} is outside this checkout`);
  const path = rel.split(sep).join(posix.sep);
  if (parseSpecRef(`Spec: ${path}`) !== path)
    throw new BatonError(`--spec ${value} is not a spec path`, { hint: 'Name a .md file, e.g. docs/specs/<name>.md.' });
  return path;
}
