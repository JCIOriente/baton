#!/usr/bin/env node
// baton: deterministic operations for the baton workflow.
// Skills tell the agent *when* to do something; this CLI does it the same way every time.

import { create, list, next, show, statusSet, unblock } from './commands/backlog.mjs';
import { claim, release, start, status, worktree } from './commands/execution.mjs';
import { handoff } from './commands/handoff.mjs';
import { done, reviewers, structure, verify } from './commands/integration.mjs';
import { doctor, upstream } from './commands/maintenance.mjs';
import { context, hooks, init, labels, showConfig } from './commands/setup.mjs';
import { print } from './commands/shared.mjs';
import { BatonError } from './lib/util.mjs';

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

main().catch((err) => {
  if (err instanceof BatonError) {
    process.stderr.write(`baton: ${err.message}\n${err.hint ? `hint: ${err.hint}\n` : ''}`);
    process.exit(err.exitCode);
  }
  process.stderr.write(`baton: unexpected error\n${err.stack}\n`);
  process.exit(2);
});
