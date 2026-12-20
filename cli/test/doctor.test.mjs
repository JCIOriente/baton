// doctorFindings: what `baton doctor` reports for a loaded config, without printing or exit codes.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { doctorFindings } from '../commands/maintenance.mjs';
import { PLUGIN_ROOT } from '../commands/shared.mjs';
import { DEFAULT_CONFIG } from '../lib/config.mjs';

/** A loaded config for an empty directory, as `loadConfig` returns it. */
function loadedIn(t, { found = false, config = {} } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-doctor-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { root: dir, top: dir, path: join(dir, '.baton/config.json'), found, config: { ...DEFAULT_CONFIG, ...config } };
}

test('doctor_findings_reports_missing_config', (t) => {
  const findings = doctorFindings({ loaded: loadedIn(t), pluginRoot: PLUGIN_ROOT });
  assert.deepEqual(findings, [{ kind: 'config', message: 'No .baton/config.json (run `baton init`)' }]);
});

test('doctor_findings_reports_tool_not_on_path', (t) => {
  const config = { validate: [{ name: 'check', run: 'no-such-tool-baton-doctor --all' }] };
  const findings = doctorFindings({ loaded: loadedIn(t, { found: true, config }), pluginRoot: PLUGIN_ROOT });
  assert.ok(findings.some((f) => f.kind === 'tool' && f.message === "'no-such-tool-baton-doctor' (used by 'check') is not on PATH"));
});
