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
// lines is caught.
const FLAGS = String.raw`(?:\s+-{1,2}[A-Za-z][\w-]*(?:[ =](?:"[^"]*"|'[^']*'|\S+))?)*`;
const PORCELAIN = new RegExp(String.raw`\bgh(?:${FLAGS}\s+(?!api\b|auth\s+login\b)[a-z][a-z-]*(?=[\s\"'\x60)]|$)|\s+api${FLAGS}\s+graphql\b)`);

const SELF_CHECK = () => {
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
  ]) {
    assert.ok(PORCELAIN.test(text), `should match: ${JSON.stringify(text)}`);
  }
  for (const text of [
    'gh api user',
    'gh auth login',
    'gh api repos/{owner}/{repo}/pulls',
    'gh api -X POST repos/{owner}/{repo}/pulls',
    'gh -R o/r api repos/o/r/pulls',
    'gh --hostname github.com api user',
    'with `gh`, you',
  ]) {
    assert.ok(!PORCELAIN.test(text), `should not match: ${JSON.stringify(text)}`);
  }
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
