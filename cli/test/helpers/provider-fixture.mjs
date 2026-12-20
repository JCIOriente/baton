import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../../lib/config.mjs';
import { GithubProvider } from '../../lib/providers/github.mjs';

export const ok = (value) => ({ code: 0, stdout: value === undefined ? '' : JSON.stringify(value), stderr: '' });
export const httpFail = (status, name = 'Not Found') => ({ code: 1, stdout: '', stderr: `gh: ${name} (HTTP ${status})` });

/** A provider whose gh is `answer(method, path, body)`; `calls` lists each as `METHOD path`. */
export function provider({ repo = null, answer, options }) {
  const calls = [];
  const bodies = [];
  const optsSeen = [];
  const gh = (args, opts = {}) => {
    assert.equal(args[0], 'api', `only gh api: ${args.join(' ')}`);
    const method = args[1] === '-X' ? args[2] : 'GET';
    const path = args.find((a, i) => i > 0 && !a.startsWith('-') && !['POST', 'PATCH', 'PUT', 'DELETE'].includes(a) && args[i - 1] !== '--input');
    const body = opts.input === undefined ? undefined : JSON.parse(opts.input);
    optsSeen.push(opts);
    calls.push(`${method} ${path}`);
    bodies.push(body);
    return answer(method, path, body);
  };
  const config = structuredClone(DEFAULT_CONFIG);
  config.tasks.repo = repo;
  return { p: new GithubProvider(config, '/tmp', { gh, ...options }), calls, bodies, optsSeen };
}

export const rest = (n, extra = {}) => ({
  number: n,
  title: `T${n}`,
  body: null,
  state: 'open',
  html_url: `https://github.com/o/r/issues/${n}`,
  assignees: [{ login: 'a', id: 1 }],
  labels: [{ name: 'x', color: 'f' }],
  ...extra,
});
export const R = 'repos/{owner}/{repo}';

export const review = (login, state) => ({ user: { login }, state });
