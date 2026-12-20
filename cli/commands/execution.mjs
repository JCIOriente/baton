import { branchName, currentBranch, currentTop, git, hasUncommittedChanges, isInWorktrees, issueFromBranch, listWorktrees, worktreeBase } from '../lib/git.mjs';
import { getProvider } from '../lib/providers/github.mjs';
import { parseDependencies } from '../lib/tasks.mjs';
import { BatonError, oneLine, slugify } from '../lib/util.mjs';
import { runSetup } from '../lib/verify.mjs';
import { cleanDecision, isStale } from '../lib/worktree-clean.mjs';
import { createWorktree, removeWorktree, worktreeRows } from '../lib/worktrees.mjs';
import { issueArg, opts, print, requireConfig, runValidation } from './shared.mjs';

/** createWorktree, with its warnings written to stderr: also when it throws, before the error line. */
function createWorktreeWarning(root, config, branch) {
  const writeAll = (warnings = []) => {
    for (const w of warnings) process.stderr.write(`warning: ${w}\n`);
  };
  try {
    const res = createWorktree(root, config, branch);
    writeAll(res.warnings);
    return res;
  } catch (err) {
    writeAll(err.warnings);
    throw err;
  }
}

export function claim(argv) {
  const { values, positionals } = opts(argv, { force: { type: 'boolean' } });
  const { root, config } = requireConfig();
  const n = issueArg(positionals);
  const res = claimTask(getProvider(config, root), n, values.force);
  if (values.json) return print({ number: n, already: res.already });
  print(res.already ? `#${n} was already yours.` : `Claimed #${n}.`);
}

function claimTask(provider, n, force) {
  if (!force) {
    const open = provider.openNumbers();
    const blocking = parseDependencies(provider.get(n).body).filter((d) => open.has(d));
    if (blocking.length) {
      throw new BatonError(`#${n} depends on open task(s) ${blocking.map((d) => `#${d}`).join(', ')}`, { hint: 'Finish those first, or pass --force.' });
    }
  }
  return provider.claim(n);
}

export function release(argv) {
  const { positionals, values } = opts(argv, { reason: { type: 'string' } });
  const { root, config } = requireConfig();
  const n = issueArg(positionals);
  getProvider(config, root).release(n, { reason: values.reason ?? 'released' });
  print(`Released #${n}.`);
}

export function start(argv) {
  const { values, positionals } = opts(argv, { force: { type: 'boolean' }, 'no-baseline': { type: 'boolean' } });
  const { root, config } = requireConfig();
  const n = issueArg(positionals);
  const res = claimTask(getProvider(config, root), n, values.force);
  const existing = listWorktrees(root).find((w) => issueFromBranch(config, w.branch) === n);
  // A stale record (directory gone) keeps its branch: createWorktree prunes it and checks the branch out again.
  const path =
    existing && !isStale(existing) ? existing.path : createWorktreeWarning(root, config, existing?.branch ?? branchName(config, n, res.task.title)).path;

  const setup = runSetup(config.setup, path);
  if (!setup.ok) {
    throw new BatonError(`Setup failed in ${path}`, {
      hint: 'Fix the setup step (see output above), then rerun `baton start`. The claim and worktree are kept.',
    });
  }
  const baseline = config.workflow.baselineOnStart && !values['no-baseline'] ? runValidation(config, path, { label: 'baseline' }) : null;

  const branch = currentBranch(path);
  if (values.json) return print({ number: n, path, branch, baseline: baseline && { ok: baseline.ok, results: baseline.results } });
  const lines = [`Task #${n} ready in ${path}`, `branch: ${branch}`];
  if (baseline && !baseline.ok) {
    const failed = baseline.results.find((r) => r.status === 'failed' && r.blocking);
    lines.push(`baseline: '${failed.name}' ALREADY FAILS before any change. Report it; don't count it against this task or "fix" it silently.`);
  } else if (baseline) lines.push('baseline: validation passes before any change.');
  for (const r of baseline?.results ?? []) {
    if (r.status === 'failed' && !r.blocking) lines.push(`baseline: advisory '${r.name}' fails (${r.reason})`);
  }
  lines.push('Next: work only inside that directory.');
  print(lines.join('\n'));
}

export function worktree(argv) {
  const [sub, ...rest] = argv;
  const { values, positionals } = opts(rest, {
    force: { type: 'boolean' },
    setup: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    'delete-branch': { type: 'boolean' },
  });
  const { root, config } = requireConfig();
  if (sub === 'list' || !sub) {
    const rows = listWorktrees(root).map((w) => ({ ...w, task: issueFromBranch(config, w.branch) }));
    if (values.json) return print(rows);
    return print(rows.map((w) => `${w.task ? `#${w.task}`.padEnd(7) : '-'.padEnd(7)} ${w.branch ?? '(detached)'}  ${w.path}`).join('\n'));
  }
  if (sub === 'add') {
    const branch = slugify(positionals[0] ?? '');
    if (!branch) throw new BatonError('Expected a worktree name with letters or digits, e.g. `baton worktree add orgs-spec`');
    if (branch === config.git.baseBranch) {
      throw new BatonError(`'${branch}' is the base branch`, { hint: 'Pick another name; work on the base branch goes through a branch of its own.' });
    }
    // git cannot hold refs/heads/task next to refs/heads/task/12-x, so the task prefix is off limits.
    if (`${config.git.branchPrefix}/`.startsWith(`${branch}/`)) {
      throw new BatonError(`'${branch}' clashes with the task branch prefix '${config.git.branchPrefix}/'`, { hint: 'Pick another name.' });
    }
    if (listWorktrees(root).some((w) => w.branch === branch && w.path === root)) {
      throw new BatonError(`Branch ${branch} is checked out in the main checkout`, {
        hint: `Switch the main checkout back to ${config.git.baseBranch}, or pick another name.`,
      });
    }
    const { path, created } = createWorktreeWarning(root, config, branch);
    if (values.setup && !runSetup(config.setup, path).ok) {
      throw new BatonError(`Setup failed in ${path}`, { hint: 'Fix the setup step (see output above), then rerun with --setup. The worktree is kept.' });
    }
    if (values.json) return print({ path, branch, created });
    return print([`Worktree ${created ? 'ready' : 'already exists'} in ${path}`, `branch: ${branch}`, 'Next: work only inside that directory.'].join('\n'));
  }
  if (sub === 'remove') {
    // A number is a task (`worktree remove 12`); anything else is a name from `worktree add`.
    // Only a positive number can be a task, so a name like `0` from `worktree add` takes the name path.
    const n = /^#?\d*[1-9]\d*$/.test(positionals[0] ?? '') ? issueArg(positionals) : null;
    const name = n ? null : slugify(positionals[0] ?? '');
    if (!n && !name) throw new BatonError('Expected a task number or worktree name, e.g. `baton worktree remove orgs-spec`');
    const label = n ? `#${n}` : name;
    const all = listWorktrees(root);
    // An all-digit name from `worktree add` (e.g. 2027) is tried when no task matches the number.
    const wt = n
      ? (all.find((w) => issueFromBranch(config, w.branch) === n) ?? all.find((w) => w.branch === slugify(positionals[0])))
      : all.find((w) => w.branch === name);
    if (!wt) throw new BatonError(`No worktree for ${label}`);
    if (!isStale(wt) && !values.force && hasUncommittedChanges(wt.path)) {
      throw new BatonError(`Worktree for ${label} has uncommitted changes`, { hint: 'Commit or discard them, or pass --force.' });
    }
    if (removeWorktree(root, wt, { force: values.force }) === 'pruned') {
      return print(`Worktree ${wt.path} was already missing on disk; cleared its record (branch ${wt.branch} kept).`);
    }
    return print(`Removed worktree ${wt.path} (branch ${wt.branch} kept).`);
  }
  if (sub === 'prune') {
    git(['worktree', 'prune'], { cwd: root });
    return print('Pruned stale worktree records.');
  }
  if (sub === 'clean') return printClean(root, cleanWorktrees(root, config, values), values);
  throw new BatonError(`Unknown worktree subcommand '${sub}'`);
}

/**
 * `worktree clean`: removes the worktrees whose PR is merged (or closed, with --force). The whole
 * plan is made before anything changes, so a gh failure leaves every worktree as it was. Only
 * worktrees inside `.worktrees/` are judged; the others are listed and never touched. Returns
 * `{ rows, failed, warnings }`; the caller prints.
 */
function cleanWorktrees(root, config, values) {
  const provider = getProvider(config, root);
  const here = currentTop();
  const plan = listWorktrees(root)
    .filter((w) => w.path !== root)
    .map((w) => ({ w, ...cleanDecision(provider, config, w, { root, here, force: values.force }) }));
  const dryRun = values['dry-run'];
  let failed = false;
  // `git worktree prune` is repo-wide, so a stale outside record is locked while the plan runs,
  // then unlocked; one that was already locked is left as it is.
  const shielded = [];
  let rows;
  try {
    for (const { w, action } of plan) {
      if (dryRun || action !== 'outside' || w.locked || !isStale(w)) continue;
      git(['worktree', 'lock', '--reason', 'baton worktree clean is running', w.path], { cwd: root });
      shielded.push(w.path);
    }
    // Each row is carried out on its own, so one failure still leaves a full report of what changed.
    rows = plan.map(({ w, pr, state, action, reason }) => {
      const row = { branch: w.branch, path: w.path, task: issueFromBranch(config, w.branch), pr, state, action, reason };
      const isMergedRemoval = state === 'merged' && action === 'remove';
      const deleteBranch = values['delete-branch'] && isMergedRemoval;
      if (dryRun) {
        if (!isMergedRemoval) return row;
        return { ...row, reason: `${reason}; branch ${deleteBranch ? 'would be deleted' : 'kept'}` };
      }
      if (action !== 'remove' && action !== 'prune') return row;
      try {
        removeWorktree(root, w);
      } catch (err) {
        if (!(err instanceof BatonError)) throw err;
        failed = true;
        return { ...row, action: 'skip', reason: `removal failed: ${oneLine(err.message)}` };
      }
      if (!isMergedRemoval) return row;
      if (!deleteBranch) return { ...row, reason: `${reason}; branch kept` };
      const tip = git(['rev-parse', '--short', `refs/heads/${w.branch}`], { cwd: root }).stdout;
      // -D, not -d: after a squash merge git never sees the branch as merged.
      const deleted = git(['branch', '-D', w.branch], { cwd: root, allowFail: true });
      if (deleted.code !== 0) {
        failed = true;
        return { ...row, reason: `${reason}; branch deletion failed: ${oneLine(deleted.stderr)}` };
      }
      return { ...row, reason: `${reason}; branch deleted (was ${tip})` };
    });
  } finally {
    for (const path of shielded) git(['worktree', 'unlock', path], { cwd: root, allowFail: true });
  }
  return { rows, failed, warnings: [] };
}

function printClean(root, { rows, failed, warnings }, values) {
  for (const w of warnings) process.stderr.write(`warning: ${w}\n`);
  if (failed) process.exitCode = 1;
  const dryRun = values['dry-run'];
  if (values.json) return print(rows);
  if (!rows.length) return print('No worktrees to clean.');
  const groups = [
    [dryRun ? 'Would remove' : 'Removed', ['remove', 'prune']],
    ['Kept', ['keep']],
    ['Skipped', ['skip']],
  ];
  const lines = [];
  for (const [heading, actions] of groups) {
    const members = rows.filter((r) => actions.includes(r.action));
    if (!members.length) continue;
    lines.push(`${heading}:`, ...members.map((r) => `  ${r.branch ?? r.path}  ${r.reason}`));
  }
  const outside = rows.filter((r) => r.action === 'outside');
  if (outside.length) {
    lines.push(
      `Outside .worktrees/ (not cleaned; every worktree belongs in ${worktreeBase(root)}/):`,
      ...outside.map((r) => `  ${r.branch ?? r.path}  ${r.path}`),
    );
  }
  if (dryRun) lines.push('Dry run: nothing changed.');
  print(lines.join('\n'));
}

export function status(argv) {
  const { values } = opts(argv);
  const { root, config } = requireConfig();
  // Not in worktreeRows, so handoff's facts keep their shape.
  const rows = worktreeRows(root, config).map((r) => ({ ...r, outside: !isInWorktrees(root, r.path) }));
  if (values.json) return print(rows.map(({ stale, ...row }) => row));
  const note = (r) => `${r.stale ? ' (missing; baton worktree prune)' : r.dirty ? ' (uncommitted)' : ''}${r.outside ? ' (outside .worktrees/)' : ''}`;
  print(
    rows.length
      ? rows.map((r) => `${r.current ? '*' : ' '} ${r.task ? `#${r.task} ` : ''}${r.branch ?? '(detached)'}${note(r)}\n    ${r.path}`).join('\n')
      : 'No worktrees.',
  );
}
