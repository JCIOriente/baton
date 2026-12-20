// Provider-independent task logic. Pure functions only, so they are easy to test.

const DEP_LINE = /^\s*(?:[-*]\s*)?(?:depends on|blocked by|dependencies)\s*:\s*(.+)$/im;

/** Parse `Depends on: #12, #14` (or `Blocked by:`) lines from an issue body. Same-repo refs only. */
export function parseDependencies(body = '') {
  const deps = new Set();
  for (const line of body.split('\n')) {
    const m = line.match(DEP_LINE);
    if (!m) continue;
    for (const ref of m[1].matchAll(/(?<![\w/])#(\d+)/g)) deps.add(Number(ref[1]));
  }
  return [...deps].sort((a, b) => a - b);
}

/** `priority:p0` -> 0. Unprioritized tasks sort last. */
export function priorityOf(labels, prefix) {
  for (const l of labels) {
    const name = typeof l === 'string' ? l : l.name;
    if (name.startsWith(prefix)) {
      const m = name.slice(prefix.length).match(/^p?(\d+)$/i);
      if (m) return Number(m[1]);
    }
  }
  return 99;
}

export function labelNames(labels = []) {
  return labels.map((l) => (typeof l === 'string' ? l : l.name));
}

/** Derive a single status from labels/assignees/state. */
export function statusOf(task, labels) {
  if (task.state && task.state.toLowerCase() === 'closed') return 'done';
  const names = labelNames(task.labels);
  if (names.includes(labels.review)) return 'review';
  if (names.includes(labels.inProgress)) return 'in-progress';
  if (names.includes(labels.blocked)) return 'blocked';
  if (names.includes(labels.ready)) return 'ready';
  return 'triage';
}

/**
 * Choose the next claimable tasks: ready, unassigned, all dependencies closed.
 * `openNumbers` is the set of currently open issue numbers in the repo.
 */
export function rankClaimable(tasks, labels, openNumbers) {
  return tasks
    .filter((t) => statusOf(t, labels) === 'ready')
    .filter((t) => (t.assignees ?? []).length === 0)
    .map((t) => ({ ...t, deps: parseDependencies(t.body), priority: priorityOf(t.labels, labels.priorityPrefix) }))
    .filter((t) => t.deps.every((d) => !openNumbers.has(d)))
    .sort((a, b) => a.priority - b.priority || a.number - b.number);
}

/**
 * Blocked tasks that can go back to ready: they declare dependencies and all of them are closed.
 * Tasks blocked for other reasons (no declared dependencies) are left alone.
 */
export function unblockable(blockedTasks, openNumbers) {
  return blockedTasks.filter((t) => {
    const deps = parseDependencies(t.body);
    return deps.length > 0 && deps.every((d) => !openNumbers.has(d));
  });
}
