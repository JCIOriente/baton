import { readFileSync } from 'node:fs';
import { getProvider } from '../lib/providers/github.mjs';
import { parseDependencies, rankClaimable, unblockable } from '../lib/tasks.mjs';
import { BatonError } from '../lib/util.mjs';
import { issueArg, opts, print, requireConfig, summarize } from './shared.mjs';

function table(rows) {
  if (!rows.length) return '(none)';
  return rows.map((r) => `#${String(r.number).padEnd(5)} ${r.status.padEnd(12)} ${(r.assignees.join(',') || '-').padEnd(14)} ${r.title}`).join('\n');
}

export function list(argv) {
  const { values } = opts(argv, { status: { type: 'string' }, mine: { type: 'boolean' } });
  const { root, config } = requireConfig();
  const provider = getProvider(config, root);
  let rows = provider.list({ assignee: values.mine ? '@me' : undefined }).map((t) => summarize(t, config.tasks.labels));
  if (values.status) rows = rows.filter((r) => r.status === values.status);
  print(values.json ? rows : table(rows));
}

export function next(argv) {
  const { values } = opts(argv, { limit: { type: 'string', default: '5' } });
  const { root, config } = requireConfig();
  const provider = getProvider(config, root);
  const ranked = rankClaimable(provider.list({ label: config.tasks.labels.ready }), config.tasks.labels, provider.openNumbers())
    .slice(0, Number(values.limit))
    .map((t) => ({ number: t.number, title: t.title, priority: t.priority === 99 ? null : t.priority, deps: t.deps, url: t.url }));
  if (values.json) return print(ranked);
  print(ranked.length ? ranked.map((t) => `#${t.number} [p${t.priority ?? '-'}] ${t.title}`).join('\n') : 'No claimable tasks.');
}

export function show(argv) {
  const { values, positionals } = opts(argv);
  const { root, config } = requireConfig();
  const provider = getProvider(config, root);
  const t = provider.get(issueArg(positionals));
  const open = provider.openNumbers();
  const deps = parseDependencies(t.body).map((d) => ({ number: d, open: open.has(d) }));
  const out = { ...summarize(t, config.tasks.labels), deps, body: t.body };
  if (values.json) return print(out);
  const depLine = deps.length ? deps.map((d) => `#${d.number}${d.open ? ' (open)' : ' (done)'}`).join(', ') : 'none';
  print(`#${out.number} ${out.title}\nstatus: ${out.status}  assignees: ${out.assignees.join(', ') || '-'}\ndepends on: ${depLine}\n${out.url}\n\n${out.body}`);
}

export function create(argv) {
  const { values } = opts(argv, {
    title: { type: 'string' },
    body: { type: 'string' },
    'body-file': { type: 'string' },
    priority: { type: 'string' },
    'depends-on': { type: 'string' },
    ready: { type: 'boolean' },
    label: { type: 'string', multiple: true },
  });
  if (!values.title) throw new BatonError('--title is required');
  const { root, config } = requireConfig();
  let body = values['body-file'] ? readFileSync(values['body-file'], 'utf8') : (values.body ?? '');
  if (values['depends-on']) {
    const refs = values['depends-on'].split(',').map((s) => `#${s.trim().replace(/^#/, '')}`);
    body = `${body.trimEnd()}\n\nDepends on: ${refs.join(', ')}\n`;
  }
  const labelList = [...(values.label ?? [])];
  if (values.ready) labelList.push(config.tasks.labels.ready);
  const priority = values.priority === undefined ? undefined : Number(values.priority);
  if (priority !== undefined && !(priority >= 0 && priority <= 3)) throw new BatonError('--priority must be 0-3');
  const created = getProvider(config, root).create({ title: values.title, body, labels: labelList, priority });
  print(values.json ? created : `Created #${created.number} ${created.url}`);
}

export function statusSet(argv) {
  const { positionals } = opts(argv);
  const { root, config } = requireConfig();
  const n = issueArg(positionals);
  getProvider(config, root).setStatus(n, positionals[1]);
  print(`#${n} -> ${positionals[1]}`);
}

export function unblock(argv) {
  const { values } = opts(argv, { 'dry-run': { type: 'boolean' } });
  const { root, config } = requireConfig();
  const provider = getProvider(config, root);
  const candidates = unblockable(provider.list({ label: config.tasks.labels.blocked }), provider.openNumbers());
  if (!values['dry-run']) for (const t of candidates) provider.setStatus(t.number, 'ready');
  const rows = candidates.map((t) => ({ number: t.number, title: t.title }));
  if (values.json) return print(rows);
  const verb = values['dry-run'] ? 'Would unblock' : 'Unblocked';
  print(rows.length ? rows.map((t) => `${verb} #${t.number} ${t.title}`).join('\n') : 'Nothing to unblock.');
}
