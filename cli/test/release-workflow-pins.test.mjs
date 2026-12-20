// Runner and Node version pins, and the npm pack step, in the release template and in baton's own workflows.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { jobsOf, stepsOf } from './helpers/workflow-yaml.mjs';

const workflow = () => readFileSync(new URL('../../templates/release/release.yml', import.meta.url), 'utf8');

test('release template pins ubuntu-26.04 runners', () => {
  const jobs = jobsOf(workflow());
  for (const [name, text] of Object.entries(jobs)) {
    assert.match(text, /^ {4}runs-on: ubuntu-26\.04$/m, `${name} runs on ubuntu-26.04`);
  }
});

test('baton workflows pin ubuntu-26.04 runners', () => {
  const wfDir = new URL('../../.github/workflows/', import.meta.url).pathname;
  const files = readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  for (const f of files) {
    for (const [name, text] of Object.entries(jobsOf(readFileSync(join(wfDir, f), 'utf8')))) {
      assert.match(text, /^ {4}runs-on: ubuntu-26\.04$/m, `${f} ${name} runs on ubuntu-26.04`);
    }
  }
});

test('release template uses Node 24 or newer', () => {
  const versions = [...workflow().matchAll(/^\s*node-version: "?(\d+)/gm)].map((m) => Number(m[1]));
  assert.ok(versions.length > 0, 'template sets a node version');
  for (const v of versions) assert.ok(v >= 24, `node-version ${v} is at least 24`);
});

test('baton ci and drift workflows set up Node 24 or newer before running node', () => {
  const wfDir = new URL('../../.github/workflows/', import.meta.url).pathname;
  for (const f of ['ci.yml', 'drift.yml']) {
    const steps = stepsOf(readFileSync(join(wfDir, f), 'utf8').split(/^jobs:$/m)[1]);
    const setup = steps.findIndex((st) => /^uses: actions\/setup-node@[0-9a-f]{40} # v\d+/m.test(st));
    assert.notEqual(setup, -1, `${f} has a pinned setup-node step`);
    const version = steps[setup].match(/node-version: "?(\d+)/);
    assert.ok(version && Number(version[1]) >= 24, `${f} sets node-version 24 or newer`);
    const firstNode = steps.findIndex((st) => /^\s*(run: |\s+)[^\n]*\b(node|npm|make)\b/m.test(st) && /run:/.test(st));
    assert.ok(firstNode === -1 || setup < firstNode, `${f} sets up Node before its first node/npm/make step`);
  }
});

// npm pack does not create its destination: without the mkdir, build-npm fails with ENOENT.
test('baton release workflow creates the pack destination before npm pack', () => {
  const own = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  const pack = /^ {6}- run: \|\n {10}mkdir -p "\$RUNNER_TEMP\/pack"\n {10}npm pack --pack-destination "\$RUNNER_TEMP\/pack"$/m;
  assert.match(jobsOf(own)['build-npm'], pack);
});
