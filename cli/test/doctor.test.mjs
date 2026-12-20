// doctorFindings: what `baton doctor` reports for a loaded config, without printing or exit codes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLUGIN_ROOT } from '../commands/shared.mjs';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import { doctorFindings } from '../lib/doctor.mjs';

/** A loaded config for an empty directory, as `loadConfig` returns it. */
function loadedIn(t, { found = false, config = {} } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-doctor-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The guard checks of a found config run git in the checkout, so it must be a real repo.
  if (found) {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const res = spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
  }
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
