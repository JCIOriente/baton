import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { currentTop, ensureExcluded, fetchRemote, git, hasUncommittedChanges, issueFromBranch, listWorktrees, worktreeBase } from './git.mjs';
import { getProvider } from './providers/github.mjs';
import { BatonError, oneLine } from './util.mjs';
import { cleanDecision, isStale } from './worktree-clean.mjs';

/**
 * Prunes the stale record `w` and returns the worktrees left. git never prunes a locked record,
 * so one that survives (e.g. a locked worktree on an unmounted drive) is an error, not success.
 */
export function pruneStale(root, w) {
  git(['worktree', 'prune'], { cwd: root });
  const worktrees = listWorktrees(root);
  if (worktrees.some((x) => x.path === w.path)) {
    throw new BatonError(`Worktree ${w.path} is missing on disk but its record is locked`, {
      hint: `Remount it if it lives on a removable drive, or run \`git worktree unlock ${w.path}\` and retry.`,
    });
  }
  return worktrees;
}

/**
 * Removes the worktree `w` with `git worktree remove` (`force` discards uncommitted changes), or
 * only clears its record when the folder is already gone. Returns 'removed' or 'pruned'. The
 * branch is always kept.
 */
export function removeWorktree(root, w, { force = false } = {}) {
  if (isStale(w)) {
    pruneStale(root, w);
    return 'pruned';
  }
  git(['worktree', 'remove', ...(force ? ['--force'] : []), w.path], { cwd: root });
  return 'removed';
}

/**
 * The worktree for `branch` under `worktreeBase`: an existing one is reused, an existing local
 * branch is checked out, otherwise the branch starts from the remote base with no upstream.
 * A stale record for the branch is pruned first, so the worktree is made again. A new worktree
 * is refused over a tracked `.worktrees`. Either way the folder is added to `info/exclude` first.
 * Returns `{ path, created, warnings }`; a throw after a warning carries it as `err.warnings`.
 */
export function createWorktree(root, config, branch) {
  const warnings = [];
  try {
    let worktrees = listWorktrees(root);
    let existing = worktrees.find((w) => w.branch === branch);
    if (existing && isStale(existing)) {
      worktrees = pruneStale(root, existing);
      existing = worktrees.find((w) => w.branch === branch);
    }
    // Also on reuse, so a removed line comes back.
    const { warning } = ensureExcluded(root);
    if (warning) warnings.push(warning);
    if (existing) return { path: existing.path, created: false, warnings };
    if (git(['ls-files', '--', '.worktrees'], { cwd: root }).stdout) {
      throw new BatonError('.worktrees is tracked in this repo; baton keeps worktrees there');
    }
    const path = join(worktreeBase(root), branch.replace(/\//g, '-'));
    // Checked before git runs, so a clash never leaves a new branch behind.
    const occupant = worktrees.find((w) => w.path === path);
    if (occupant || existsSync(path)) {
      throw new BatonError(`${path} is already taken${occupant ? ` by the worktree on ${occupant.branch ?? '(detached HEAD)'}` : ''}`, {
        hint: 'Pick another name.',
      });
    }
    const localBranch = git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: root, allowFail: true });
    mkdirSync(dirname(path), { recursive: true });
    if (localBranch.code === 0) {
      git(['worktree', 'add', path, branch], { cwd: root });
      return { path, created: true, warnings };
    }
    const { remote, baseBranch } = config.git;
    const fetched = fetchRemote([remote, baseBranch], { cwd: root }).code === 0;
    const remoteBase = git(['rev-parse', '--verify', '--quiet', `${remote}/${baseBranch}`], { cwd: root, allowFail: true });
    const base = remoteBase.code === 0 ? `${remote}/${baseBranch}` : baseBranch;
    if (remoteBase.code !== 0) warnings.push(`${remote}/${baseBranch} not found; branching from the local ${baseBranch}.`);
    else if (!fetched) warnings.push(`could not fetch ${remote}/${baseBranch}; branching from the last fetched ${base}.`);
    git(['worktree', 'add', '--no-track', '-b', branch, path, base], { cwd: root });
    return { path, created: true, warnings };
  } catch (err) {
    // The caller still writes what was collected before the error line.
    if (warnings.length) err.warnings = warnings;
    throw err;
  }
}

/**
 * `worktree clean`: removes the worktrees whose PR is merged (or closed, with --force). The whole
 * plan is made before anything changes, so a gh failure leaves every worktree as it was. Only
 * worktrees inside `.worktrees/` are judged; the others are listed and never touched. Returns
 * `{ rows, failed, warnings }`; the caller prints.
 */
export function cleanWorktrees(root, config, values) {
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

/** The linked worktrees as `baton status` shows them: task ones by number, then named ones by branch. */
export function worktreeRows(root, config) {
  const here = currentTop();
  return listWorktrees(root)
    .filter((w) => w.path !== root)
    .map((w) => {
      const stale = isStale(w);
      return {
        task: issueFromBranch(config, w.branch),
        branch: w.branch,
        path: w.path,
        current: w.path === here,
        dirty: !stale && hasUncommittedChanges(w.path),
        stale,
      };
    })
    .sort((a, b) => (a.task && b.task ? a.task - b.task : a.task ? -1 : b.task ? 1 : (a.branch ?? '(detached)').localeCompare(b.branch ?? '(detached)')));
}
