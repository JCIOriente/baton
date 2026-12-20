import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CLI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

// Shrinking exception lists: later steps of #362 remove entries, the last one asserts both are empty.
// A cycle is a list of `cli/`-relative paths, order and start do not matter.
const KNOWN_CYCLES = [];
// `cli/lib/` modules that still write to the terminal or set the exit code.
const KNOWN_LIB_IO = ['cli/lib/structure.mjs', 'cli/lib/util.mjs', 'cli/lib/verify.mjs', 'cli/lib/worktrees.mjs'];

const TERMINAL_IO = ['process.stdout', 'process.stderr', 'console.', 'process.exit', 'process.exitCode'];

// `export ... from` re-exports, multi-line ones included, in `cli/lib/` modules.
const RE_EXPORT = /^[ \t]*export\b[^;'"]*?\bfrom\s*['"]/m;
const libFilesWithReExports = (sources) => [...sources].filter(([file, source]) => file.startsWith('cli/lib/') && RE_EXPORT.test(source)).map(([file]) => file);

const toPosix = (p) => p.split(sep).join('/');

// Every .mjs under cli/ except cli/test/, as `cli/`-relative paths with their source.
const readSources = () => {
  const sources = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full !== join(CLI_DIR, 'test')) walk(full);
      } else if (entry.name.endsWith('.mjs')) {
        sources.set(toPosix(join('cli', relative(CLI_DIR, full))), readFileSync(full, 'utf8'));
      }
    }
  };
  walk(CLI_DIR);
  return sources;
};

// Relative static specifiers of `import ... from`, `export ... from` and bare `import '...'`
// statements, multi-line ones included.
const STATEMENT = /^[ \t]*(?:import|export)\b(?:[^;'"]*?\bfrom\s*|\s*)(['"])(\.{1,2}\/[^'"]+)\1/gm;
const relativeSpecifiers = (source) => [...source.matchAll(STATEMENT)].map((m) => m[2]);

const buildGraph = (sources) => {
  const graph = new Map();
  for (const [file, source] of sources) {
    const deps = relativeSpecifiers(source)
      .map((spec) => toPosix(normalize(join(dirname(file), spec))))
      .filter((dep) => sources.has(dep));
    graph.set(file, [...new Set(deps)]);
  }
  return graph;
};

// Strongly connected components of more than one module (or a self import), as sorted path lists.
const findCycles = (graph) => {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  const visit = (node) => {
    index.set(node, index.size);
    low.set(node, index.get(node));
    stack.push(node);
    onStack.add(node);
    for (const next of graph.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), index.get(next)));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    const members = [];
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      members.push(member);
    } while (member !== node);
    if (members.length > 1 || (graph.get(node) ?? []).includes(node)) cycles.push(members.sort());
  };
  for (const node of graph.keys()) if (!index.has(node)) visit(node);
  return cycles.sort();
};

const cycleKey = (cycle) => [...cycle].sort().join(' <-> ');

const libImportingCommands = (graph) => {
  const found = [];
  for (const [file, deps] of graph) {
    if (!file.startsWith('cli/lib/')) continue;
    for (const dep of deps) if (dep.startsWith('cli/commands/')) found.push(`${file} imports ${dep}`);
  }
  return found;
};

const mentionsTerminalIo = (source) => TERMINAL_IO.some((pattern) => source.includes(pattern));

const libFilesWithIo = (sources) => [...sources].filter(([file, source]) => file.startsWith('cli/lib/') && mentionsTerminalIo(source)).map(([file]) => file);

test('find_cycles_reports_a_two_module_cycle', () => {
  const graph = new Map([
    ['cli/a.mjs', ['cli/b.mjs']],
    ['cli/b.mjs', ['cli/a.mjs', 'cli/c.mjs']],
    ['cli/c.mjs', []],
    ['cli/d.mjs', ['cli/c.mjs']],
  ]);
  assert.deepEqual(findCycles(graph), [['cli/a.mjs', 'cli/b.mjs']]);
  assert.deepEqual(findCycles(new Map([['cli/a.mjs', ['cli/a.mjs']]])), [['cli/a.mjs']]);
  assert.deepEqual(
    findCycles(
      new Map([
        ['cli/a.mjs', ['cli/b.mjs']],
        ['cli/b.mjs', []],
      ]),
    ),
    [],
  );
});

test('specifiers are read from single and multi-line import and export statements', () => {
  const source = [
    "import { a } from './a.mjs';",
    'import {',
    '  b,',
    '  c,',
    "} from '../lib/b.mjs';",
    "import './side.mjs';",
    "export * from './d.mjs';",
    "import { fs } from 'node:fs';",
    "// import { z } from './commented.mjs';",
  ].join('\n');
  assert.deepEqual(relativeSpecifiers(source), ['./a.mjs', '../lib/b.mjs', './side.mjs', './d.mjs']);
});

test('lib_importing_commands_fails', () => {
  const sources = new Map([
    ['cli/lib/x.mjs', "import { run } from '../commands/run.mjs';"],
    ['cli/commands/run.mjs', "import { y } from '../lib/y.mjs';"],
    ['cli/lib/y.mjs', ''],
  ]);
  assert.deepEqual(libImportingCommands(buildGraph(sources)), ['cli/lib/x.mjs imports cli/commands/run.mjs']);
  sources.set('cli/lib/x.mjs', "import { y } from './y.mjs';");
  assert.deepEqual(libImportingCommands(buildGraph(sources)), []);
});

test('cli_import_graph_has_no_unlisted_cycles', () => {
  const found = findCycles(buildGraph(readSources()));
  const known = new Set(KNOWN_CYCLES.map(cycleKey));
  const unlisted = found.filter((cycle) => !known.has(cycleKey(cycle)));
  assert.deepEqual(unlisted, [], 'import cycles under cli/ that are not in KNOWN_CYCLES');
  assert.deepEqual(libImportingCommands(buildGraph(readSources())), []);
});

test('lib_modules_do_no_terminal_io', () => {
  const unlisted = libFilesWithIo(readSources()).filter((file) => !KNOWN_LIB_IO.includes(file));
  assert.deepEqual(unlisted, [], `cli/lib modules mentioning ${TERMINAL_IO.join(', ')} outside KNOWN_LIB_IO`);
});

test('terminal_io_patterns_are_all_detected_in_lib_files_only', () => {
  for (const sample of ["process.stdout.write('x')", "process.stderr.write('x')", 'console.log(1)', 'process.exit(1)', 'process.exitCode = 1']) {
    assert.ok(mentionsTerminalIo(sample), sample);
  }
  assert.ok(!mentionsTerminalIo('const out = []; out.push(1)'));
  const sources = new Map([
    ['cli/lib/loud.mjs', 'console.log(1)'],
    ['cli/lib/quiet.mjs', 'export const a = 1;'],
    ['cli/baton.mjs', "process.stdout.write('x')"],
  ]);
  assert.deepEqual(libFilesWithIo(sources), ['cli/lib/loud.mjs']);
});

test('lib_modules_have_no_re_exports', () => {
  assert.deepEqual(libFilesWithReExports(readSources()), [], 'cli/lib modules with an `export ... from` re-export: import from the defining module instead');
  const sources = new Map([
    ['cli/lib/a.mjs', "export { x, y } from './x.mjs';"],
    ['cli/lib/b.mjs', "export {\n  x,\n} from './x.mjs';"],
    ['cli/lib/c.mjs', "export * from './x.mjs';"],
    ['cli/lib/d.mjs', "import { x } from './x.mjs';\nexport const y = x;\nexport { y as z };"],
    ['cli/baton.mjs', "export { x } from './lib/x.mjs';"],
  ]);
  assert.deepEqual(libFilesWithReExports(sources), ['cli/lib/a.mjs', 'cli/lib/b.mjs', 'cli/lib/c.mjs']);
});

test('the_walk_finds_the_cli_sources', () => {
  const sources = readSources();
  assert.ok(sources.has('cli/baton.mjs'));
  assert.ok([...sources.keys()].some((file) => file.startsWith('cli/lib/')));
  assert.ok(![...sources.keys()].some((file) => file.startsWith('cli/test/')));
});

test('exception_lists_have_no_stale_entries', () => {
  const sources = readSources();
  const found = new Set(findCycles(buildGraph(sources)).map(cycleKey));
  const staleCycles = KNOWN_CYCLES.filter((cycle) => !found.has(cycleKey(cycle))).map(cycleKey);
  assert.deepEqual(staleCycles, [], 'KNOWN_CYCLES entries that are no longer cycles: remove them');
  const withIo = new Set(libFilesWithIo(sources));
  const staleIo = KNOWN_LIB_IO.filter((file) => !withIo.has(file));
  assert.deepEqual(staleIo, [], 'KNOWN_LIB_IO entries that no longer mention terminal I/O: remove them');
});
