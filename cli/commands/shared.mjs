import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { configPath, loadConfig } from '../lib/config.mjs';
import { STAGES } from '../lib/gates.mjs';
import { currentBranch, issueFromBranch } from '../lib/git.mjs';
import { labelNames, statusOf } from '../lib/tasks.mjs';
import { BatonError } from '../lib/util.mjs';
import { runStage } from '../lib/verify.mjs';

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function print(obj, { json = false } = {}) {
  if (json || typeof obj !== 'string') process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
  else process.stdout.write(`${obj}\n`);
}

export function opts(argv, options = {}) {
  try {
    return parseArgs({
      args: argv,
      options: { json: { type: 'boolean' }, ...options },
      allowPositionals: true,
    });
  } catch (err) {
    if (!err.code?.startsWith('ERR_PARSE_ARGS_')) throw err;
    throw new BatonError(err.message.split('. ')[0], { hint: 'Run `baton help`.' });
  }
}

export function issueArg(positionals, i = 0) {
  const n = Number(String(positionals[i] ?? '').replace(/^#/, ''));
  if (!Number.isInteger(n) || n <= 0) throw new BatonError('Expected a task number, e.g. `baton claim 42`');
  return n;
}

export function requireConfig() {
  const loaded = loadConfig();
  if (!loaded.found) throw new BatonError(...(branchWithoutConfig(loaded) ?? ['No .baton/config.json in this repo', { hint: 'Run `baton init` first.' }]));
  return loaded;
}

/**
 * The error for a linked worktree whose branch predates the main checkout's config, as
 * BatonError arguments; null otherwise. Such a branch needs the base branch merged in, not a
 * second config from `baton init`.
 */
export function branchWithoutConfig({ root, top }) {
  if (top === root || !existsSync(configPath(root))) return null;
  return [
    "This checkout's branch has no .baton/config.json, but the main checkout has one",
    { hint: 'Rebase or merge the base branch into this branch; do not run `baton init` here.' },
  ];
}

/** The task the current checkout belongs to, from its branch name. */
export function currentTask(config) {
  const n = issueFromBranch(config, currentBranch());
  if (!n) throw new BatonError(`Branch '${currentBranch()}' is not a task branch (${config.git.branchPrefix}/<n>-...)`);
  return n;
}

export function summarize(t, labelsCfg) {
  return {
    number: t.number,
    title: t.title,
    status: statusOf(t, labelsCfg),
    assignees: (t.assignees ?? []).map((a) => a.login),
    labels: labelNames(t.labels),
    url: t.url,
  };
}

/**
 * Run `fn`, which returns `{ warnings }` (or throws an error carrying `warnings`), and write each
 * warning to stderr as `warning: <text>`: also when it throws, before the error line.
 */
export function withWarnings(fn) {
  const writeAll = (warnings = []) => {
    for (const w of warnings) process.stderr.write(`warning: ${w}\n`);
  };
  try {
    const res = fn();
    writeAll(res.warnings);
    return res;
  } catch (err) {
    writeAll(err.warnings);
    throw err;
  }
}

/** Where step progress and step output go: stderr, so `--json` output on stdout stays parseable. */
export const STEP_REPORT = { onLine: (text) => process.stderr.write(text), stdout: process.stderr.fd };

/** Run the validate steps of `stage` (see runStage); `only` narrows the run. */
export function runValidation(config, top, { stage = 'local', only, label = 'verify', deployable, repo } = {}) {
  if (!STAGES.includes(stage)) throw new BatonError(`unknown stage '${stage}'`, { hint: `Use one of: ${STAGES.join(', ')}.` });
  return runStage(config.validate, top, {
    stage,
    only,
    label,
    skip: config.gates?.skip,
    deployable,
    repo,
    deployables: config.deployables ?? [],
    ...STEP_REPORT,
  });
}
