import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

const walk = (dir, keep) => {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, keep));
    else if (keep(p)) out.push(p);
  }
  return out;
};

const files = [...walk(join(root, 'skills'), (p) => p.endsWith('.md')), ...walk(join(root, 'templates'), () => true)];
// `gh`, any global flags (`-R o/r`, `--hostname h`), then a subcommand other than `api` and
// `auth login`; or `gh api`, any flags, `graphql`. \s spans newlines, so a command split over two
// lines is caught. `-R`, `--repo` and `--hostname` always consume a value, so the value is never read
// as the subcommand; any other flag may take one. The subcommand ends at anything but a word or path
// continuation, so `gh pr.` and `**gh pr**` match while `gh prs`, `gh foo/bar` and `gh a.b` do not.
const VALUE = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
const FLAGS = String.raw`(?:\s+(?:(?:-R|--repo|--hostname)(?:\s+|=)${VALUE}|-{1,2}(?!(?:R|repo|hostname)(?![\w-]))[A-Za-z][\w-]*(?:[ =]${VALUE})?))*`;
const PORCELAIN = new RegExp(String.raw`\bgh(?:${FLAGS}\s+(?!api\b|auth\s+login\b)[a-z][a-z-]*(?![\w/-]|\.[\w/])|\s+api${FLAGS}\s+graphql\b)`);

const SELF_CHECK = () => {
  const failures = [];
  for (const text of [
    'gh pr view 1',
    'gh auth status',
    'gh -R o/r pr list',
    'gh --repo o/r issue list',
    'gh\n  pr create',
    'gh api graphql -f query=x',
    'gh api -X POST graphql -f query=x',
    'gh api --method POST graphql',
    'gh --hostname h pr list',
    'gh api -H "Accept: x" graphql',
    'run gh pr.',
    '**gh pr**',
    'gh pr;',
    'gh pr|head',
    'gh pr]',
  ]) {
    if (!PORCELAIN.test(text)) failures.push(`should match: ${JSON.stringify(text)}`);
  }
  for (const text of [
    'gh api user',
    'gh auth login',
    'gh api repos/{owner}/{repo}/pulls',
    'gh api -X POST repos/{owner}/{repo}/pulls',
    'gh -R o/r api repos/o/r/pulls',
    'gh --hostname github.com api user',
    'with `gh`, you',
    'gh --hostname ghe api user',
    'gh -R owner api repos/{owner}/{repo}/pulls',
  ]) {
    if (PORCELAIN.test(text)) failures.push(`should not match: ${JSON.stringify(text)}`);
  }
  assert.deepEqual(failures, [], `PORCELAIN self-check failed:\n${failures.join('\n')}`);
};

test('shipped_text_has_no_gh_porcelain', () => {
  SELF_CHECK();
  const hits = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(new RegExp(PORCELAIN.source, 'g'))) {
      const line = text.slice(0, m.index).split('\n').length;
      hits.push(`${relative(root, file)}:${line}: ${m[0].replace(/\s+/g, ' ')}`);
    }
  }
  assert.deepEqual(hits, [], `gh porcelain in shipped text:\n${hits.join('\n')}`);
});
