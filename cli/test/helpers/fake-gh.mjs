// A fake `gh` for the CLI tests: a REST router over a JSON state file. It answers `gh api` calls
// and fails every other subcommand, like gh does where GraphQL is refused.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const CLAIM = { user: { login: 'me' }, body: '<!-- baton:claim user=me nonce=abc -->', created_at: '2026-01-01T00:00:00Z' };

/** A REST issue as `issues` returns it. */
export function restIssue(number, { title = `Task ${number}`, body = '', state = 'open', labels = [], assignees = [] } = {}) {
  return {
    number,
    title,
    body,
    state,
    html_url: `https://github.com/acme/acme/issues/${number}`,
    assignees: assignees.map((login) => ({ login })),
    labels: labels.map((name) => ({ name })),
  };
}

/** A REST PR as `pulls` returns it; `state` is `OPEN`, `CLOSED` or `MERGED`. */
export function restPr(
  number,
  branch,
  { state = 'OPEN', title = `PR ${number}`, sha = `sha${number}`, draft = false, labels = [], reviewRequested = false } = {},
) {
  return {
    number,
    title,
    state: state === 'OPEN' ? 'open' : 'closed',
    merged_at: state === 'MERGED' ? '2026-01-01T00:00:00Z' : null,
    draft,
    html_url: `https://github.com/acme/acme/pull/${number}`,
    head: { ref: branch, sha },
    labels: labels.map((name) => ({ name })),
    requested_reviewers: reviewRequested ? [{ login: 'reviewer' }] : [],
  };
}

/**
 * Installs the fake as `<dir>/bin/gh`. State (all optional): `user`; `issues` (REST issues, listed and viewed);
 * `fallback` ({ title, states: { n: 'closed' }, missing: [n] }): any other issue number answers an issue
 * that `me` already claimed; `comments` ({ n: [...] }); `prs` ({ branch: [REST PRs] }); `openPrs`; `reviews`
 * ({ n: [...] }); `checkRuns` and `statuses` ({ sha: [...] }); `created` (the URL a PR creation answers);
 * `fail` (path substrings that answer HTTP 500); `loggedOut`. `setState` merges more, and is read on every call.
 */
export function installFakeGh(dir, state = {}) {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const stateFile = join(dir, 'gh-state.json');
  const logFile = join(dir, 'gh.log');
  const write = (s) => writeFileSync(stateFile, JSON.stringify(s));
  write(state);
  writeFileSync(
    join(bin, 'gh'),
    `#!${process.execPath}\nimport(${JSON.stringify(SELF)}).then((m) => m.main(${JSON.stringify(stateFile)}, ${JSON.stringify(logFile)}));\n`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  const calls = () =>
    existsSync(logFile)
      ? readFileSync(logFile, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l))
      : [];
  return {
    bin,
    calls,
    /** Each call as `METHOD path`. */
    log: () => calls().map((c) => `${c.method} ${c.path}`),
    setState: (patch) => write({ ...JSON.parse(readFileSync(stateFile, 'utf8')), ...patch }),
  };
}

function fail(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function page(items, query) {
  const size = Number(query.get('per_page') ?? 30);
  const at = Number(query.get('page') ?? 1);
  return items.slice((at - 1) * size, at * size);
}

/** Runs one fake `gh` call from `process.argv`; used by the script `installFakeGh` writes. */
export async function main(stateFile, logFile) {
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  const args = process.argv.slice(2);
  const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET';
  const target = args.find((a, i) => i > 0 && !a.startsWith('-') && !['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(a) && args[i - 1] !== '--input');
  const input = args.includes('--input') ? readFileSync(0, 'utf8') : undefined;
  appendFileSync(logFile, `${JSON.stringify({ args, method, path: target, input })}\n`);
  if (state.loggedOut) fail('To get started with GitHub CLI, please run:  gh auth login', 4);
  if ((state.fail ?? []).some((part) => target?.includes(part))) fail('gh: Server Error (HTTP 500)');
  if (args[0] !== 'api') fail(`fake gh: only 'gh api' is supported, got 'gh ${args[0]}'`);
  const [route, search = ''] = target.split('?');
  const query = new URLSearchParams(search);
  const path = route.replace(/^repos\/[^/]+\/[^/]+\//, '');
  const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
  const notFound = () => fail('gh: Not Found (HTTP 404)');
  const issueFor = (n) => {
    const found = (state.issues ?? []).find((i) => i.number === n);
    if (found) return found;
    const fb = state.fallback;
    if (!fb || (fb.missing ?? []).includes(n)) return null;
    return restIssue(n, { title: fb.title ?? 'Task', state: fb.states?.[n] ?? 'open' });
  };

  const id = (re) => path.match(re)?.[1];
  const issueNo = id(/^issues\/(\d+)$/);
  const commentsNo = id(/^issues\/(\d+)\/comments$/);
  const reviewsNo = id(/^pulls\/(\d+)\/reviews$/);
  const runsSha = id(/^commits\/([^/]+)\/check-runs$/);
  const statusSha = id(/^commits\/([^/]+)\/status$/);
  if (route === 'user') return out({ login: state.user ?? 'me' });
  if (path === 'issues' && method === 'GET') {
    const wanted = query.get('labels');
    const assignee = query.get('assignee');
    const all = (state.issues ?? []).filter((i) => {
      if (query.get('state') !== 'all' && i.state !== query.get('state')) return false;
      if (wanted && !i.labels.some((l) => l.name === wanted)) return false;
      return !assignee || i.assignees.some((a) => a.login === assignee);
    });
    return out(page(all, query));
  }
  if (issueNo && method === 'GET') return issueFor(Number(issueNo)) ? out(issueFor(Number(issueNo))) : notFound();
  if (commentsNo && method === 'GET') {
    if (!issueFor(Number(commentsNo))) return notFound();
    return out(page(state.comments?.[commentsNo] ?? (state.fallback ? [CLAIM] : []), query));
  }
  if (/^(issues|labels)\b/.test(path) && method !== 'GET') return out({});
  if (path === 'pulls' && method === 'POST') return out({ html_url: state.created ?? 'https://example.test/pr/1' });
  if (path === 'pulls' && query.has('head')) {
    const branch = decodeURIComponent(query.get('head').split(':').slice(1).join(':'));
    const wanted = query.get('state');
    return out((state.prs?.[branch] ?? []).filter((p) => wanted === 'all' || p.state === wanted));
  }
  if (path === 'pulls') return out(page(state.openPrs ?? [], query));
  if (reviewsNo) return out(state.reviews?.[reviewsNo] ?? []);
  if (runsSha) return out({ check_runs: state.checkRuns?.[runsSha] ?? [] });
  if (statusSha) return out({ statuses: state.statuses?.[statusSha] ?? [] });
  return notFound();
}
