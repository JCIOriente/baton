#!/usr/bin/env node
// baton: deterministic operations for the baton workflow.
// Skills tell the agent *when* to do something; this CLI does it the same way every time.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { create, list, next, show, statusSet, unblock } from './commands/backlog.mjs';
import { claim, release, start, status, worktree } from './commands/execution.mjs';
import { handoff } from './commands/handoff.mjs';
import { done, reviewers, structure, verify } from './commands/integration.mjs';
import { context, hooks, init, labels, showConfig } from './commands/setup.mjs';
import { branchWithoutConfig, opts, PLUGIN_ROOT, print } from './commands/shared.mjs';
import { applicableGates } from './lib/catalog.mjs';
import { loadConfig } from './lib/config.mjs';
import { lockfileFindings } from './lib/deployables.mjs';
import { detectStacks } from './lib/detect.mjs';
import { coverageFindings, normalizeStep, orderFindings } from './lib/gates.mjs';
import { GITIGNORE_FORMS, git, isInWorktrees, listWorktrees, showFile } from './lib/git.mjs';
import { commitGatesStatus, guardStatus, isDisposableClone, isMainCheckout } from './lib/git-guard.mjs';
import { deployablePathFindings } from './lib/kinds.mjs';
import { factsVsInstalled, installedVersions, loadProvenance, upstreamFindings } from './lib/provenance.mjs';
import { RELEASE_FILES, releaseFindings } from './lib/release.mjs';
import { BatonError, runShell } from './lib/util.mjs';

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
  structure,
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
