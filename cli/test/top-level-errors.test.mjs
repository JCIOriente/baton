import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const cli = new URL('../baton.mjs', import.meta.url).pathname;

// There is no CLI input that makes parseArgs throw a non-parse error, so a preload replaces
// parseArgs with one that throws the given error before baton.mjs imports it.
function batonWithParseArgsThrowing(thrown, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'baton-top-level-'));
  try {
    const preload = join(dir, 'preload.mjs');
    writeFileSync(
      preload,
      `import { createRequire } from 'node:module';
import { syncBuiltinESMExports } from 'node:module';
const util = createRequire(import.meta.url)('node:util');
util.parseArgs = () => { throw Object.assign(new Error(${JSON.stringify(thrown.message)}), ${JSON.stringify(thrown.props ?? {})}); };
syncBuiltinESMExports();
`,
    );
    return spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('unexpected_errors_print_the_stack_and_exit_2', () => {
  const res = batonWithParseArgsThrowing({ message: 'boom' }, 'claim', '1');
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /^baton: unexpected error\n/);
  assert.match(res.stderr, /Error: boom\n\s+at /);
  assert.doesNotMatch(res.stderr, /hint:/);
});

test('opts_only_converts_parse_arg_errors', () => {
  const plain = batonWithParseArgsThrowing({ message: 'not a parse error', props: { code: 'ERR_SOMETHING_ELSE' } }, 'claim', '1');
  assert.equal(plain.status, 2, plain.stderr);
  assert.match(plain.stderr, /^baton: unexpected error\n/);
  assert.match(plain.stderr, /not a parse error/);

  const parse = batonWithParseArgsThrowing({ message: 'Unknown option. More detail', props: { code: 'ERR_PARSE_ARGS_UNKNOWN_OPTION' } }, 'claim', '1');
  assert.equal(parse.status, 1, parse.stderr);
  assert.match(parse.stderr, /^baton: Unknown option\nhint: Run `baton help`\.\n$/);
});
