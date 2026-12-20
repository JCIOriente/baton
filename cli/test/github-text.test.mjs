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
const PORCELAIN = /\bgh\s+(?!api\b|auth\s+login\b)[a-z][a-z-]*/g;

test('shipped_text_has_no_gh_porcelain', () => {
  const hits = [];
  for (const file of files) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const m of line.matchAll(PORCELAIN)) hits.push(`${relative(root, file)}:${i + 1}: ${m[0]}`);
      });
  }
  assert.deepEqual(hits, [], `gh porcelain in shipped text:\n${hits.join('\n')}`);
});
