// How `baton worktree clean` judges a worktree, and the helpers it shares with the worktree commands.
import { existsSync } from 'node:fs';
import { git, hasUncommittedChanges, isInWorktrees, issueFromBranch } from './git.mjs';
import { BatonError } from './util.mjs';

const FETCH_TIMEOUT_MS = 60_000;

/**
 * `git fetch` that can't wait on a person: no credential prompt, no stdin, and a timeout. Never
 * throws; a fetch that fails or times out comes back with a non-zero `code` and the reason in `stderr`.
 * `BATON_FETCH_TIMEOUT_MS` is a test-only seam that shortens the timeout, not a user setting; anything
 * but a positive whole number is ignored.
 */
export function fetchRemote(args, { cwd } = {}) {
  const override = Number(process.env.BATON_FETCH_TIMEOUT_MS);
  const timeout = Number.isInteger(override) && override > 0 ? override : FETCH_TIMEOUT_MS;
  try {
    return git(['fetch', ...args], { cwd, allowFail: true, timeout, env: { GIT_TERMINAL_PROMPT: '0' } });
  } catch (err) {
    if (!(err instanceof BatonError)) throw err;
    return { code: 1, stdout: '', stderr: err.message };
  }
}

/** A worktree record whose directory is gone (removed by hand without `git worktree prune`). */
export function isStale(w) {
  return w.prunable || !existsSync(w.path);
}

/**
 * Sorts worktree `w` into exactly one clean-up category. The PR state on GitHub is the signal,
 * since squash merges hide merged branches from `git branch --merged`. Changes nothing.
 * A worktree outside `.worktrees/` is never judged, so it needs no PR lookup.
 * @returns {{ pr: number|null, state: string, action: 'remove'|'prune'|'keep'|'skip'|'outside', reason: string }}
 */
export function cleanDecision(provider, config, w, { root, here, force }) {
  const decide = (state, action, reason, pr = null) => ({ pr, state, action, reason });
  if (!isInWorktrees(root, w.path)) return decide('outside', 'outside', 'outside .worktrees/');
  if (w.path === here) return decide('current', 'keep', 'current worktree');
  // git refuses to remove or prune a locked worktree.
  if (w.locked) return decide('locked', 'skip', `locked; \`git worktree unlock ${w.path}\` to let clean see it`);
  if (isStale(w)) return decide('stale', 'prune', 'folder missing; record cleared');
  if (!w.branch) return decide('detached', 'skip', 'detached HEAD');

  const pr = fromGithub(() => provider.latestPullRequest(w.branch));
  const prNumber = pr?.number ?? null;
  if (hasUncommittedChanges(w.path)) return decide('dirty', 'keep', 'uncommitted changes', prNumber);
  if (!pr) return decide('no-pr', 'keep', noPrReason(provider, config, w));
  // The PR head, not the remote branch: a squash merge usually deletes the remote branch.
  // Exit 1 means "not an ancestor"; any other failure means git can't tell, usually because the PR
  // head (a commit added on GitHub) was never fetched. Both keep the worktree, with different reasons.
  const isAncestor = () => git(['merge-base', '--is-ancestor', 'HEAD', pr.headRefOid], { cwd: w.path, allowFail: true }).code;
  let ancestry = isAncestor();
  // Once the branch is deleted, only refs/pull/<N>/head still reaches the head. Fetching it updates
  // no ref but FETCH_HEAD, so a dry run does it too and its plan stays accurate.
  const pullRef = `pull/${pr.number}/head`;
  let fetched = null;
  if (ancestry !== 0 && ancestry !== 1) {
    fetched = fetchRemote(['--quiet', config.git.remote, pullRef], { cwd: w.path });
    if (fetched.code === 0) ancestry = isAncestor();
  }
  if (ancestry === 1) return decide('dirty', 'keep', `commits not in PR #${pr.number}`, prNumber);
  if (ancestry !== 0) {
    const hint = `git fetch ${config.git.remote} ${pullRef}`;
    // A network or auth failure must not look like a head that's missing on the remote.
    const failure = fetched && fetched.code !== 0 ? `; fetch failed: ${oneLine(fetched.stderr)}` : '';
    return decide('unverified', 'keep', `PR #${pr.number} head ${pr.headRefOid.slice(0, 7)} not available locally; run \`${hint}\`${failure}`, prNumber);
  }
  if (pr.state === 'MERGED') return decide('merged', 'remove', `PR #${pr.number} merged`, prNumber);
  if (pr.state === 'CLOSED') {
    return force
      ? decide('closed', 'remove', `PR #${pr.number} closed without merging`, prNumber)
      : decide('closed', 'skip', `PR #${pr.number} closed without merging; --force removes it`, prNumber);
  }
  return decide('open', 'keep', `PR #${pr.number} open`, prNumber);
}

function noPrReason(provider, config, w) {
  const parts = ['no PR'];
  const task = issueFromBranch(config, w.branch);
  if (task && isIssueClosed(provider, task)) parts.push(`issue #${task} is closed`);
  const { remote, baseBranch } = config.git;
  const base = [`${remote}/${baseBranch}`, baseBranch].find(
    (ref) => git(['rev-parse', '--verify', '--quiet', ref], { cwd: w.path, allowFail: true }).code === 0,
  );
  if (base && git(['rev-list', '--count', `${base}..HEAD`], { cwd: w.path }).stdout === '0') parts.push(`no commits beyond ${base}`);
  return parts.join('; ');
}

/** False when the issue can't be read (deleted, transferred): it only adds detail to a kept row. */
function isIssueClosed(provider, task) {
  try {
    return provider.get(task).state.toLowerCase() === 'closed';
  } catch (err) {
    if (!(err instanceof BatonError)) throw err;
    return false;
  }
}

export function oneLine(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/** Runs a GitHub lookup, turning a gh failure into a hint to log in; the defaults are `worktree clean`'s. */
export function fromGithub(lookup, { what = 'PR state', hint = 'Install gh and run `gh auth login`, then retry. Nothing was changed.' } = {}) {
  try {
    return lookup();
  } catch (err) {
    if (!(err instanceof BatonError)) throw err;
    throw new BatonError(`Could not read ${what} from GitHub: ${err.message}`, { hint });
  }
}
