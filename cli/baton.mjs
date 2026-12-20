#!/usr/bin/env node
// baton: deterministic operations for the baton workflow.
// Skills tell the agent *when* to do something; this CLI does it the same way every time.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { create, list, next, show, statusSet, unblock } from './commands/backlog.mjs';
import { claim, release, start, status, worktree } from './commands/execution.mjs';
import { context, hooks, init, labels, showConfig } from './commands/setup.mjs';
import { branchWithoutConfig, currentTask, opts, PLUGIN_ROOT, print, requireConfig, runValidation, summarize } from './commands/shared.mjs';
import { applicableGates } from './lib/catalog.mjs';
import { CONFIG_DIR, CONFIG_FILE, loadConfig } from './lib/config.mjs';
import { lockfileFindings } from './lib/deployables.mjs';
import { detectStacks } from './lib/detect.mjs';
import { coverageFindings, normalizeStep, orderFindings } from './lib/gates.mjs';
import {
  aheadBehind,
  branchDiff,
  currentBranch,
  currentTop,
  GITIGNORE_FORMS,
  git,
  hasUncommittedChanges,
  isInWorktrees,
  issueFromBranch,
  listWorktrees,
  showFile,
  unpushedCount,
} from './lib/git.mjs';
import { commitGatesStatus, guardStatus, isDisposableClone, isMainCheckout } from './lib/git-guard.mjs';
import {
  groupBySpec,
  HANDOFF_TEMPLATE_PATH,
  leaveAloneCandidates,
  linkPullRequests,
  normalizeSpecPath,
  openStatusItems,
  parseSpecRef,
  renderHandoff,
} from './lib/handoff.mjs';
import { deployablePathFindings } from './lib/kinds.mjs';
import { factsVsInstalled, installedVersions, loadProvenance, upstreamFindings } from './lib/provenance.mjs';
import { fromGithub, getProvider } from './lib/providers/github.mjs';
import { prBody, reviewState } from './lib/pull-request.mjs';
import { changelogGuard, overrideFindings, RELEASE_FILES, releaseEnabledIn, releaseFindings } from './lib/release.mjs';
import { selectReviewers } from './lib/reviewers.mjs';
import { runStructure } from './lib/structure.mjs';
import { BatonError, runShell } from './lib/util.mjs';
import { formatSummary, stageJson, timeTriggerLine } from './lib/verify.mjs';
import { worktreeRows } from './lib/worktrees.mjs';

const USAGE = `baton <command> [options]

Setup
  init [--force] [--labels]        Create .baton/config.json (detects stacks); --labels also creates GitHub labels
  labels                           Create/update status and priority labels on GitHub
  config                           Print the resolved config
  context                          Print the session context the hook injects
  hooks install [--json]           Install the git guard that refuses commits in the main checkout

Backlog
  list [--status S] [--mine]       List open tasks (S: triage|ready|in-progress|review|blocked)
  next [--limit N]                 Claimable tasks: ready, unassigned, dependencies closed, by priority
  show <n>                         Task details with dependency state
  create --title T [--body B | --body-file F] [--priority 0-3] [--depends-on 1,2] [--ready]
  status-set <n> <status>          Move a task to ready|in-progress|review|blocked
  unblock [--dry-run]              Move blocked tasks whose dependencies are all closed back to ready

Execution
  claim <n>                        Claim a task (race-safe)
  release <n> [--reason R]         Give a task back
  start <n> [--no-baseline]        Claim + worktree + branch, run setup, then a baseline validation
  worktree list | prune            Local worktrees / drop stale worktree records
  worktree add <name> [--setup] [--json]
                                   Worktree on a new branch <name> from the base branch, for work that is
                                   not a task (spec, plan, docs, config); --setup runs the setup steps
  worktree remove <n|name> [--force]
                                   Remove a task's or a named worktree; the branch is kept
  worktree clean [--dry-run] [--delete-branch] [--force] [--json]
                                   Remove worktrees whose PR is merged (closed too with --force); keeps
                                   open, no-PR, dirty and the current one; --delete-branch drops merged
                                   local branches
  status                           Local task and named worktrees
  handoff [--spec PATH] [--json]   Draft the next session's prompt from GitHub and git state (read-only)

Integration
  verify [--stage S] [--only NAME] [--deployable PATH | --repo]
                                   Run the validation steps of stage S (commit|local|ci, default local);
                                   --only NAME keeps the steps named NAME or covering gate NAME;
                                   --deployable PATH runs the deployable steps covering PATH; --repo the repo steps
  structure [--json] [--suggest-allowlist]   Check source files against the size limit and allowlist
  reviewers [--all]                Reviewer briefs to dispatch, with the changed files each should focus on
  done [--draft] [--title T] [--body-file F] [--skip-review REASON]
                                   Verify, push and open a PR for the current task, mark it review.
                                   With requireReview, the body must hold \`Reviewed-at: <HEAD sha>\`

Maintenance
  doctor                           This repo: config, tools on PATH, stacks not enabled, dependencies
                                   outside what baton's guides assume (offline)
  upstream                         baton itself: upstream changes to adapted files and new releases
                                   outside asserted versions (network, needs gh)

Add --json to any read command for machine-readable output.`;

const commands = {
  init,
  labels,
  config: showConfig,
  context,
  hooks,
  list,
  next,
  show,
  create,
  'status-set': statusSet,
  unblock,
  reviewers,
  claim,
  release,
  start,
  worktree,
  status,
  handoff,
  verify,
  structure: (argv) => {
    const { values } = opts(argv, { 'suggest-allowlist': { type: 'boolean' } });
    const { top, config } = loadConfig();
    if (!runStructure(top, config, { json: !!values.json, suggestAllowlist: !!values['suggest-allowlist'] }).ok) process.exitCode = 1;
  },
  done,
  doctor,
  upstream,
};

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') return print(USAGE);
  const fn = commands[cmd];
  if (!fn) throw new BatonError(`Unknown command '${cmd}'`, { hint: 'Run `baton help`.' });
  const end = rest.indexOf('--');
  if ((end === -1 ? rest : rest.slice(0, end)).some((a) => a === '-h' || a === '--help')) return print(USAGE);
  await fn(rest);
}

// --- Backlog --------------------------------------------------------------

function reviewers(argv) {
  const { values } = opts(argv, { all: { type: 'boolean' } });
  const { config } = requireConfig();
  const { selected, skipped } = selectReviewers(config, branchDiff(config), { all: values.all });
  const rows = selected.map((r) => ({ name: r.name, brief: join(PLUGIN_ROOT, 'reviewers', `${r.name}.md`), focus: r.focus }));
  if (values.json) return print({ reviewers: rows, skipped });
  const lines = rows.map((r) => `${r.name.padEnd(16)} ${r.brief}`);
  if (skipped.length) lines.push(`(skipped, the diff provably doesn't touch their stack: ${skipped.join(', ')}; --all to include)`);
  print(lines.join('\n'));
}

// --- Execution ------------------------------------------------------------

const GITHUB_LIST_LIMIT = 1000;

/**
 * `handoff`: the next session's prompt (or, with --json, its facts) from one issue list, one PR
 * list and local git state. Reads only: git takes no optional locks, so not even the index changes.
 */
function handoff(argv) {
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

// --- Integration ----------------------------------------------------------

function verify(argv) {
  const { values } = opts(argv, { stage: { type: 'string' }, only: { type: 'string' }, deployable: { type: 'string' }, repo: { type: 'boolean' } });
  const { config } = requireConfig();
  const res = runValidation(config, currentTop(), { stage: values.stage, only: values.only, deployable: values.deployable, repo: values.repo });
  print(values.json ? stageJson(res) : [formatSummary(res), timeTriggerLine(res, config.verify?.maxMinutes)].filter(Boolean).join('\n'));
  if (!res.ok) process.exitCode = 1;
}

function done(argv) {
  const { values } = opts(argv, {
    draft: { type: 'boolean' },
    'body-file': { type: 'string' },
    title: { type: 'string' },
    'skip-review': { type: 'string' },
  });
  const { root, config } = requireConfig();
  const top = currentTop();
  const n = currentTask(config);
  let extra = values['body-file'] ? readFileSync(values['body-file'], 'utf8') : '';
  if (hasUncommittedChanges(top)) throw new BatonError('Uncommitted changes in this worktree', { hint: 'Commit your work before `baton done`.' });

  // Changelog gate: read the switch from the base branch, not the worktree, so the PR that turns
  // releases on can still remove the hand-written `## Unreleased` section.
  const diff = branchDiff(config);
  let releaseEnabled = false;
  if (diff) {
    // Only "not in the base tree" means off; any other git failure is reported, not read as off.
    const path = `${CONFIG_DIR}/${CONFIG_FILE}`;
    const inBase = git(['ls-tree', '--name-only', diff.base, '--', path], { cwd: top }).stdout !== '';
    const baseConfig = inBase ? git(['show', `${diff.base}:${path}`], { cwd: top }).stdout : '';
    releaseEnabled = releaseEnabledIn(baseConfig);
    const guard = changelogGuard({ files: diff.files, releaseEnabled });
    if (!guard.ok) throw new BatonError(guard.reason);
  } else {
    process.stderr.write('warning: the base branch could not be resolved, so the CHANGELOG and commit override checks were skipped.\n');
  }

  // Review gate: a draft PR may precede review; a ready PR needs a review of exactly this commit,
  // or an explicit, visible reason for skipping it.
  if (config.workflow.requireReview && !values.draft) {
    if (values['skip-review']) {
      extra = `${extra.trim()}\n\n**Review skipped:** ${values['skip-review']}\n`;
    } else {
      const state = reviewState(extra, git(['rev-parse', 'HEAD'], { cwd: top }).stdout);
      if (!state.ok) {
        throw new BatonError(`Not reviewed: ${state.reason}`, {
          hint: 'Run baton:review on the current HEAD, put a `Reviewed-at: <sha>` line in --body-file, or pass --draft / --skip-review "<reason>".',
        });
      }
    }
  }

  // Commit override gate: release-please reads the squash-merged PR body, so a stray marker would
  // replace this PR's changelog entry. Checked before validation to fail fast on the author's text,
  // and again on the final body, whose lines carry config step names and skip or advisory reasons.
  const checkOverrides = (body) => {
    if (!releaseEnabled) return;
    const findings = overrideFindings(body);
    if (findings.length) {
      throw new BatonError(`The PR body would drop changelog entries:\n${findings.map((f) => `  - ${f}`).join('\n')}`, {
        hint: 'In prose, write "commit override block" instead of the marker. Keep a real block well-formed: the BEGIN line, Conventional Commit headers or Release-As / BREAKING CHANGE footers, then the END line.',
      });
    }
  };
  checkOverrides(prBody(n, extra, null));

  const res = runValidation(config, top);
  process.stderr.write(`\n${formatSummary(res)}\n`);
  if (!res.ok) throw new BatonError('Validation failed; not opening a PR.');
  const body = prBody(n, extra, res);
  checkOverrides(body);

  const provider = getProvider(config, root);
  const branch = currentBranch(top);
  // Task branches have a single owner (the claimant), so a lease-protected force push
  // after a rebase is safe; it still refuses if someone else pushed to the branch.
  git(['push', '--force-with-lease', '-u', config.git.remote, branch], { cwd: top });
  const task = provider.get(n);
  let pr = provider.findPullRequest(branch);
  if (!pr) {
    const url = provider.openPullRequest({ branch, title: values.title ?? task.title, body, base: config.git.baseBranch, draft: values.draft });
    pr = { url };
  }
  provider.setStatus(n, 'review');
  if (values.json) return print({ number: n, pr: pr.url });
  print(`#${n} is in review: ${pr.url}`);
}

// --- Maintenance ----------------------------------------------------------

function doctor(argv) {
  const { values } = opts(argv);
  const findings = [];
  const loaded = loadConfig();
  if (!loaded.found) {
    const branch = branchWithoutConfig(loaded);
    const message = branch ? `${branch[0]} (${branch[1].hint.replace(/\.$/, '')})` : 'No .baton/config.json (run `baton init`)';
    findings.push({ kind: 'config', message });
  }
  // The checks of the config and its files read the checkout this runs in (`top`); the guard
  // checks read the main checkout (`root`).
  const { root, top, config } = loaded;

  for (const step of [...config.setup, ...config.validate]) {
    const tool = step.run.trim().split(/\s+/)[0];
    if (!/^[\w.-]+$/.test(tool)) continue;
    if (runShell(`command -v ${tool} >/dev/null 2>&1`) !== 0)
      findings.push({ kind: 'tool', message: `'${tool}' (used by '${step.name ?? step.run}') is not on PATH` });
    if (step.cwd && !existsSync(join(top, step.cwd)))
      findings.push({ kind: 'config', message: `cwd '${step.cwd}' of '${step.name ?? step.run}' does not exist` });
  }
  if (Object.hasOwn(config.git, 'worktreeRoot')) {
    findings.push({ kind: 'config', message: 'git.worktreeRoot is no longer used; worktrees always live in .worktrees/ (delete the key)' });
  }
  const notEnabled = detectStacks(top).stacks.filter((s) => !config.stacks.includes(s));
  if (notEnabled.length) findings.push({ kind: 'stacks', message: `Detected but not enabled: ${notEnabled.join(', ')}` });

  for (const f of factsVsInstalled(loadProvenance(PLUGIN_ROOT), installedVersions(top))) {
    findings.push({
      ...f,
      message: `${f.pkg.replace(/^\w+:/, '')} ${f.installed} installed, but ${f.file} assumes ${f.requires} (${f.fact}). Upgrade, or record the exception in the project conventions.`,
    });
  }

  if (loaded.found) {
    const files = {};
    for (const path of [...RELEASE_FILES, 'package.json', 'Cargo.toml']) {
      if (existsSync(join(top, path))) files[path] = readFileSync(join(top, path), 'utf8');
    }
    findings.push(...releaseFindings({ config, files }));
    findings.push(...coverageFindings(config, applicableGates({ root: top, config }), top));
    findings.push(...orderFindings(config.validate.map(normalizeStep)));
    for (const message of [...lockfileFindings({ root: top, config }), ...deployablePathFindings({ root: top, config })]) {
      findings.push({ kind: 'deployables', message });
    }
  }

  // The guard stands down in CI and cloud sessions; a bare repo has no main checkout to protect.
  if (loaded.found && config.hooks.worktreeOnly && !isDisposableClone() && isMainCheckout(root)) {
    const guard = guardStatus(root);
    if (guard !== 'installed') findings.push({ kind: 'worktree', message: `The git guard is ${guard} (run \`baton hooks install\`)` });
    // symbolic-ref also answers on an unborn branch, where `rev-parse HEAD` fails.
    const head = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root, allowFail: true });
    const branch = head.code === 0 ? head.stdout : 'a detached HEAD';
    if (branch !== config.git.baseBranch) {
      findings.push({
        kind: 'worktree',
        message: `The main checkout ${root} is on ${branch}, not ${config.git.baseBranch}. Switch it back; changes happen in linked worktrees.`,
      });
    }
    for (const w of listWorktrees(root)) {
      if (w.path !== root && !isInWorktrees(root, w.path)) {
        findings.push({ kind: 'worktree', message: `worktree ${w.branch ?? '(detached)'} is outside .worktrees/ (${w.path})` });
      }
    }
    // The committed file, as tools that read only .gitignore see it. git drops trailing whitespace, not leading.
    const gitignore = showFile(root, 'HEAD', '.gitignore') ?? '';
    if (!gitignore.split('\n').some((line) => GITIGNORE_FORMS.includes(line.trimEnd()))) {
      findings.push({ kind: 'worktree', message: ".gitignore doesn't ignore .worktrees/ (add the line /.worktrees/ in a PR)" });
    }
  }
  // Unlike the guard, the commit gates run in linked worktrees, so they matter whatever hooks.worktreeOnly says.
  if (loaded.found && !isDisposableClone() && commitGatesStatus(root, config) === 'missing') {
    findings.push({ kind: 'worktree', message: 'The commit-gates hook is missing, but a validate step runs in the commit stage (run `baton hooks install`)' });
  }

  if (values.json) print(findings);
  else print(findings.length ? findings.map((f) => `- [${f.kind}] ${f.message}`).join('\n') : 'No problems found.');
  if (findings.length) process.exitCode = 1;
}

async function upstream(argv) {
  const { values } = opts(argv);
  const findings = await upstreamFindings(loadProvenance(PLUGIN_ROOT));
  if (values.json) print(findings);
  else if (!findings.length) print('Upstream sources and asserted versions are current.');
  else {
    const lines = [];
    for (const f of findings) {
      if (f.kind === 'upstream') {
        lines.push(`UPSTREAM ${f.source} (${f.repo}) is ${f.ahead} commits ahead of the baseline${f.truncated ? ' (file list truncated)' : ''}:`);
        for (const c of f.changed) lines.push(`  ${c.status.padEnd(9)} ${c.filename} (+${c.additions} -${c.deletions}) -> ${c.local}`);
      } else if (f.kind === 'release') lines.push(`RELEASE  ${f.pkg} latest ${f.latest} is outside ${f.requires}: re-check ${f.file} (${f.fact})`);
      else lines.push(`ERROR    ${f.source ?? f.fact}: ${f.message}`);
    }
    print(lines.join('\n'));
  }
  if (findings.length) process.exitCode = 1;
}

main().catch((err) => {
  if (err instanceof BatonError) {
    process.stderr.write(`baton: ${err.message}\n${err.hint ? `hint: ${err.hint}\n` : ''}`);
    process.exit(err.exitCode);
  }
  process.stderr.write(`baton: unexpected error\n${err.stack}\n`);
  process.exit(2);
});
