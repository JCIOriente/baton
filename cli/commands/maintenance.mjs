import { loadConfig } from '../lib/config.mjs';
import { doctorFindings } from '../lib/doctor.mjs';
import { loadProvenance, upstreamFindings } from '../lib/provenance.mjs';
import { opts, PLUGIN_ROOT, print } from './shared.mjs';

export function doctor(argv) {
  const { values } = opts(argv);
  const findings = doctorFindings({ loaded: loadConfig(), pluginRoot: PLUGIN_ROOT });
  if (values.json) print(findings);
  else print(findings.length ? findings.map((f) => `- [${f.kind}] ${f.message}`).join('\n') : 'No problems found.');
  if (findings.length) process.exitCode = 1;
}

export async function upstream(argv) {
  const { values } = opts(argv);
  const findings = await upstreamFindings(loadProvenance(PLUGIN_ROOT));
  if (values.json) print(findings);
  else if (!findings.length) print('Upstream sources and asserted versions are current.');
  else {
    const lines = [];
    for (const f of findings) {
      if (f.kind === 'upstream') {
        lines.push(`UPSTREAM ${f.source} (${f.repo}) is ${f.ahead} commits ahead of the baseline${f.truncated ? ' (file list truncated)' : ''}:`);
        for (const c of f.changed) lines.push(`  ${c.status.padEnd(9)} ${c.filename} (+${c.additions} -${c.deletions}) -> ${c.local}`);
      } else if (f.kind === 'release') lines.push(`RELEASE  ${f.pkg} latest ${f.latest} is outside ${f.requires}: re-check ${f.file} (${f.fact})`);
      else lines.push(`ERROR    ${f.source ?? f.fact}: ${f.message}`);
    }
    print(lines.join('\n'));
  }
  if (findings.length) process.exitCode = 1;
}
