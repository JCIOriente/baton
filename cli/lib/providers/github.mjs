import { randomBytes } from 'node:crypto';
import { activeClaim, claimComment, releaseComment } from '../claims.mjs';
import { labelNames } from '../tasks.mjs';
import { BatonError, run } from '../util.mjs';

const PAGE = 100;
const GH_TIMEOUT_MS = 60_000;
const enc = encodeURIComponent;

const mapIssue = (i) => ({
  number: i.number,
  title: i.title,
  body: i.body ?? '',
  state: String(i.state).toUpperCase(),
  assignees: (i.assignees ?? []).map((a) => ({ login: a.login })),
  labels: (i.labels ?? []).map((l) => ({ name: typeof l === 'string' ? l : l.name })),
  url: i.html_url,
});

const pullState = (pr) => (pr.merged_at ? 'MERGED' : String(pr.state).toUpperCase());

/** GitHub Issues task provider, implemented on `gh api` REST calls (no GraphQL, so it works where that is refused). */
export class GithubProvider {
  /** `gh` runs `gh <args>` and returns `{ code, stdout, stderr }`; tests inject it. Each call is cut off after `timeout` ms. */
  constructor(config, root, { gh, timeout = GH_TIMEOUT_MS } = {}) {
    this.config = config;
    this.labels = config.tasks.labels;
    this.root = root;
    this.timeout = timeout;
    this.runner = gh ?? ((args, opts) => run('gh', args, { cwd: root, ...opts }));
    const [owner, name] = (config.tasks.repo ?? '').split('/');
    // With no `tasks.repo`, gh fills these placeholders from the git remote.
    this.owner = config.tasks.repo ? owner : '{owner}';
    this.repo = `repos/${this.owner}/${config.tasks.repo ? name : '{repo}'}`;
  }

  /** One REST call; the parsed JSON body (null when empty). A 4xx/5xx raises, unless its code is in `absorb`. */
  api(path, { method = 'GET', body, absorb = [] } = {}) {
    const args = ['api', ...(method === 'GET' ? [] : ['-X', method]), path, ...(body === undefined ? [] : ['--input', '-'])];
    const res = this.runner(args, { input: body === undefined ? undefined : JSON.stringify(body), allowFail: true, timeout: this.timeout });
    if (res.code !== 0) {
      if (absorb.some((m) => (typeof m === 'number' ? res.stderr.includes(`HTTP ${m}`) : m.test(`${res.stderr}\n${res.stdout}`)))) return null;
      throw new BatonError(`gh ${args.join(' ')} failed (exit ${res.code})\n${res.stderr || res.stdout}`);
    }
    return res.stdout ? JSON.parse(res.stdout) : null;
  }

  /** Items of a list endpoint (or of `key` in its body), page by page, until `limit` kept items, a short page or (with `trustTotal`) `total_count` reached. `keep` filters each item. */
  paged(path, { limit = Infinity, keep = () => true, key, trustTotal = true } = {}) {
    const out = [];
    let seen = 0;
    for (let page = 1; out.length < limit; page++) {
      const body = this.api(`${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`);
      const items = (key ? body?.[key] : body) ?? [];
      out.push(...items.filter(keep));
      seen += items.length;
      if (items.length < PAGE || (trustTotal && seen >= (body?.total_count ?? Infinity))) break;
    }
    return out.slice(0, limit);
  }

  currentUser() {
    if (!this._user) this._user = this.api('user').login;
    return this._user;
  }

  list({ state = 'open', label, assignee, limit = 200 } = {}) {
    const query = [`state=${enc(state)}`];
    if (label) query.push(`labels=${enc(label)}`);
    if (assignee) query.push(`assignee=${enc(assignee === '@me' ? this.currentUser() : assignee)}`);
    return this.paged(`${this.repo}/issues?${query.join('&')}`, { limit, keep: (i) => !i.pull_request }).map(mapIssue);
  }

  openNumbers() {
    return new Set(this.list({ state: 'open', limit: 1000 }).map((i) => i.number));
  }

  get(number, { comments = false } = {}) {
    const raw = this.api(`${this.repo}/issues/${number}`);
    if (raw.pull_request) throw new BatonError(`#${number} is a pull request, not an issue`);
    const issue = mapIssue(raw);
    if (comments) {
      issue.comments = this.paged(`${this.repo}/issues/${number}/comments`).map((c) => ({
        author: { login: c.user?.login },
        body: c.body,
        createdAt: c.created_at,
      }));
    }
    return issue;
  }

  create({ title, body, labels = [], priority }) {
    const all = [...labels];
    if (priority !== undefined) all.push(`${this.labels.priorityPrefix}p${priority}`);
    const made = this.api(`${this.repo}/issues`, { method: 'POST', body: { title, body: body ?? '', labels: all } });
    return { url: made.html_url, number: made.number };
  }

  comment(number, body) {
    this.api(`${this.repo}/issues/${number}/comments`, { method: 'POST', body: { body } });
  }

  edit(number, { addLabels = [], removeLabels = [], addAssignees = [], removeAssignees = [] }) {
    const issue = `${this.repo}/issues/${number}`;
    if (addLabels.length) this.api(`${issue}/labels`, { method: 'POST', body: { labels: addLabels } });
    // A 404 means the label is not on the issue, which is what was wanted.
    for (const name of removeLabels) this.api(`${issue}/labels/${enc(name)}`, { method: 'DELETE', absorb: [404] });
    if (addAssignees.length) this.api(`${issue}/assignees`, { method: 'POST', body: { assignees: addAssignees } });
    if (removeAssignees.length) this.api(`${issue}/assignees`, { method: 'DELETE', body: { assignees: removeAssignees } });
  }

  /** Move a task to exactly one status label. */
  setStatus(number, status) {
    const map = { ready: this.labels.ready, 'in-progress': this.labels.inProgress, review: this.labels.review, blocked: this.labels.blocked };
    if (!map[status]) throw new BatonError(`Unknown status '${status}'`);
    const current = labelNames(this.get(number).labels);
    const removeLabels = Object.values(map).filter((l) => l !== map[status] && current.includes(l));
    this.edit(number, { addLabels: [map[status]], removeLabels });
  }

  /**
   * Claim a task. Posts a marker comment, assigns, then re-reads the thread:
   * if an earlier claim exists, this claim loses and is rolled back.
   */
  claim(number) {
    const me = this.currentUser();
    const before = this.get(number, { comments: true });
    if (before.state.toLowerCase() === 'closed') throw new BatonError(`#${number} is closed`);

    const existing = activeClaim(before.comments);
    if (existing?.user === me) return { claimed: true, already: true, task: before };
    if (existing) throw new BatonError(`#${number} is already claimed by @${existing.user}`);
    const others = before.assignees.map((a) => a.login).filter((l) => l !== me);
    if (others.length) throw new BatonError(`#${number} is assigned to @${others.join(', @')}`);

    const nonce = randomBytes(4).toString('hex');
    this.comment(number, claimComment(me, nonce));

    const after = this.get(number, { comments: true });
    const winner = activeClaim(after.comments);
    if (!winner || winner.user !== me || winner.nonce !== nonce) {
      this.comment(number, releaseComment(me, `lost claim race to @${winner?.user ?? 'unknown'}`, nonce));
      throw new BatonError(`Lost claim race on #${number} to @${winner?.user ?? 'unknown'}`);
    }
    this.edit(number, {
      addAssignees: [me],
      addLabels: [this.labels.inProgress],
      removeLabels: labelNames(after.labels).filter((l) => l === this.labels.ready || l === this.labels.blocked),
    });
    return { claimed: true, already: false, task: after };
  }

  release(number, { reason = 'released', status = 'ready' } = {}) {
    const me = this.currentUser();
    const task = this.get(number, { comments: true });
    const claim = activeClaim(task.comments);
    if (claim && claim.user !== me) throw new BatonError(`#${number} is claimed by @${claim.user}, not you`);
    this.comment(number, releaseComment(me, reason, claim?.nonce));
    this.edit(number, { removeAssignees: [me] });
    this.setStatus(number, status);
  }

  /** Create the status/priority labels if missing. Idempotent. */
  ensureLabels() {
    const defs = [
      [this.labels.ready, '0e8a16', 'Ready to be claimed'],
      [this.labels.inProgress, 'fbca04', 'Claimed and being worked on'],
      [this.labels.review, '1d76db', 'PR open, awaiting review'],
      [this.labels.blocked, 'b60205', 'Waiting on a dependency or decision'],
      ...[0, 1, 2, 3].map((p) => [`${this.labels.priorityPrefix}p${p}`, ['d93f0b', 'e99695', 'f9d0c4', 'ededed'][p], `Priority ${p}`]),
    ];
    for (const [name, color, description] of defs) {
      const made = this.api(`${this.repo}/labels`, { method: 'POST', body: { name, color, description }, absorb: [/already_exists/] });
      if (made === null) this.api(`${this.repo}/labels/${enc(name)}`, { method: 'PATCH', body: { color, description } });
    }
    return defs.map((d) => d[0]);
  }

  openPullRequest({ branch, title, body, base, draft = false }) {
    return this.api(`${this.repo}/pulls`, { method: 'POST', body: { head: branch, base, title, body, draft } }).html_url;
  }

  findPullRequest(branch) {
    const pr = this.api(`${this.repo}/pulls?head=${this.owner}%3A${enc(branch)}&state=open`)?.[0];
    return pr ? { number: pr.number, url: pr.html_url, title: pr.title } : null;
  }

  /**
   * Open PRs with what `baton handoff` shows of them; a result of `limit` rows means more may exist.
   * `headRefOid` and `reviewRequested` are what `pullRequestStatus` needs.
   */
  listPullRequests({ limit = 1000 } = {}) {
    return this.paged(`${this.repo}/pulls?state=open`, { limit }).map((pr) => ({
      number: pr.number,
      title: pr.title,
      headRefName: pr.head.ref,
      isDraft: Boolean(pr.draft),
      labels: (pr.labels ?? []).map((l) => ({ name: l.name })),
      url: pr.html_url,
      headRefOid: pr.head.sha,
      reviewRequested: Boolean(pr.requested_reviewers?.length || pr.requested_teams?.length),
    }));
  }

  /** The newest PR (highest number) from `branch` in any state, with its head commit, or null. */
  latestPullRequest(branch) {
    const prs = this.api(`${this.repo}/pulls?head=${this.owner}%3A${enc(branch)}&state=all&per_page=${PAGE}`) ?? [];
    const newest = prs.reduce((best, pr) => (!best || pr.number > best.number ? pr : best), null);
    return newest && { number: newest.number, state: pullState(newest), url: newest.html_url, headRefOid: newest.head.sha };
  }

  /**
   * Review and check state of a PR from `listPullRequests` (`number`, `headRefOid`, `reviewRequested`).
   * `reviewDecision` ignores branch protection's required review count, which REST does not expose.
   */
  pullRequestStatus(pr) {
    const latest = new Map();
    for (const r of this.paged(`${this.repo}/pulls/${pr.number}/reviews`)) {
      if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) latest.set(r.user?.login, r.state);
    }
    const states = [...latest.values()];
    let reviewDecision = null;
    if (states.includes('CHANGES_REQUESTED')) reviewDecision = 'CHANGES_REQUESTED';
    else if (states.includes('APPROVED')) reviewDecision = 'APPROVED';
    else if (pr.reviewRequested) reviewDecision = 'REVIEW_REQUIRED';

    const runs = this.paged(`${this.repo}/commits/${pr.headRefOid}/check-runs`, { key: 'check_runs' });
    const contexts = this.paged(`${this.repo}/commits/${pr.headRefOid}/status`, { key: 'statuses', trustTotal: false });
    return {
      reviewDecision,
      statusCheckRollup: [
        ...runs.map((c) => ({ status: String(c.status).toUpperCase(), conclusion: c.conclusion ? String(c.conclusion).toUpperCase() : null })),
        ...contexts.map((c) => ({ state: String(c.state).toUpperCase() })),
      ],
    };
  }
}

export function getProvider(config, root, options) {
  if (config.tasks.provider === 'github') return new GithubProvider(config, root, options);
  throw new BatonError(`Unsupported task provider '${config.tasks.provider}'`);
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
