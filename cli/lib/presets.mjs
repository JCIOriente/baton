// Recorded choices (ADR-0004): the `presets`, `tools` and `ci` keys of .baton/config.json, and
// the session-context lines that show them.
import { KNOWN_STACKS } from './config.mjs';
import { isPlainObject } from './util.mjs';

// The presets baton ships: the stack each one covers and the guide that holds its Preset section.
export const PRESETS = Object.freeze({
  'web-frontend': Object.freeze({ stack: 'react', guide: 'react' }),
  'node-service': Object.freeze({ stack: 'node', guide: 'node' }),
  'rust-service': Object.freeze({ stack: 'rust', guide: 'rust' }),
});

const PRESET_STACKS = Object.values(PRESETS).map((p) => p.stack);
const PRESET_FIELDS = ['choices', 'platforms', 'stacks', 'adr'];
const CI_FIELDS = ['enabled', 'reason'];
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it rejects.
const CONTROL = /[\x00-\x1f\x7f]/;

// A key that isn't kebab-case is shown quoted, so a control character in it can't break the line.
const show = (key) => (KEBAB.test(key) ? key : JSON.stringify(key));

/** The problem with a string value, or null when it is a non-empty string free of control characters. */
function stringProblem(value) {
  if (typeof value !== 'string' || !value.trim()) return 'must be a non-empty string';
  if (CONTROL.test(value)) return 'must not contain a control character';
  return null;
}

/** Problems in a map of kebab-case keys to strings, each as `<at>.<key>: <problem>`. */
function mapProblems(at, map) {
  const problems = [];
  for (const [key, value] of Object.entries(map)) {
    if (!KEBAB.test(key)) problems.push(`${at}.${show(key)}: key must be kebab-case`);
    else {
      const p = stringProblem(value);
      if (p) problems.push(`${at}.${key}: ${p}`);
    }
  }
  return problems;
}

function listProblems(at, list, known) {
  if (!Array.isArray(list) || list.length === 0) return [`${at}: must be a non-empty array`];
  const problems = [];
  list.forEach((item, i) => {
    const p = stringProblem(item);
    if (p) problems.push(`${at}: item ${i} ${p}`);
    else if (known && !known.includes(item)) problems.push(`${at}: unknown stack '${item}' (known: ${known.join(', ')})`);
  });
  return problems;
}

function entryProblems(name, entry) {
  const at = `presets.${name}`;
  if (!isPlainObject(entry)) return [`${at}: must be an object`];
  const problems = [];
  for (const field of Object.keys(entry)) {
    if (!PRESET_FIELDS.includes(field)) problems.push(`${at}.${show(field)}: unknown field (known: ${PRESET_FIELDS.join(', ')})`);
  }
  const { choices, platforms, stacks, adr } = entry;
  if (!isPlainObject(choices) || Object.keys(choices).length === 0) {
    problems.push(`${at}.choices: must be a non-empty object of concern to choice`);
  } else problems.push(...mapProblems(`${at}.choices`, choices));
  if (platforms !== undefined) problems.push(...listProblems(`${at}.platforms`, platforms));
  else if (name === 'web-frontend') problems.push(`${at}.platforms: required for web-frontend`);
  if (stacks !== undefined) problems.push(...listProblems(`${at}.stacks`, stacks, KNOWN_STACKS));
  else if (!Object.hasOwn(PRESETS, name)) problems.push(`${at}.stacks: required for a custom preset`);
  const adrProblem = adr === undefined ? 'required' : stringProblem(adr);
  if (adrProblem) problems.push(`${at}.adr: ${adrProblem}`);
  return problems;
}

function ciProblems(ci) {
  if (!isPlainObject(ci)) return ['ci: must be an object'];
  const problems = [];
  for (const field of Object.keys(ci)) {
    if (!CI_FIELDS.includes(field)) problems.push(`ci.${show(field)}: unknown field (known: ${CI_FIELDS.join(', ')})`);
  }
  if (typeof ci.enabled !== 'boolean') problems.push('ci.enabled: required, must be a boolean');
  if (ci.reason !== undefined) {
    const p = stringProblem(ci.reason);
    if (p) problems.push(`ci.reason: ${p}`);
  } else if (ci.enabled === false) problems.push('ci.reason: required when enabled is false');
  return problems;
}

/**
 * Problems in `presets`, `tools` and `ci`, each as `presets.<name>.<field>: ...`, `tools.<key>: ...`
 * or `ci.<field>: ...`. Absent keys are not recorded, which is not a problem.
 */
export function validatePresets(config) {
  const problems = [];
  const { presets, tools, ci } = config;
  if (presets !== undefined) {
    if (!isPlainObject(presets)) problems.push('presets: must be an object');
    else {
      for (const [name, entry] of Object.entries(presets)) {
        if (!KEBAB.test(name)) problems.push(`presets.${show(name)}: name must be kebab-case`);
        else problems.push(...entryProblems(name, entry));
      }
    }
  }
  if (tools !== undefined) {
    if (!isPlainObject(tools)) problems.push('tools: must be an object');
    else problems.push(...mapProblems('tools', tools));
  }
  if (ci !== undefined) problems.push(...ciProblems(ci));
  return problems;
}

const pairs = (map) =>
  Object.entries(map)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');

/** The "Recorded choices" block, or [] when none of `presets`, `tools` and `ci` is present. */
export function recordedChoiceLines(config) {
  const { presets, tools, ci } = config;
  if (presets === undefined && tools === undefined && ci === undefined) return [];
  const lines = ['Recorded choices (a change is a new brief and ADR):'];
  for (const [name, entry] of Object.entries(presets ?? {})) {
    const source = Object.hasOwn(PRESETS, name) ? `stacks/${PRESETS[name].guide}.md, Preset` : `custom, covers ${entry.stacks.join(', ')}`;
    const platforms = entry.platforms ? `; platforms ${entry.platforms.join(', ')}` : '';
    lines.push(`- preset ${name} (${source}): ${pairs(entry.choices)}${platforms}; ADR ${entry.adr}`);
  }
  if (tools !== undefined) lines.push(`- tools: ${pairs(tools)}`);
  if (ci !== undefined) lines.push(ci.enabled ? '- CI: enabled' : `- CI: none (${ci.reason})`);
  return lines;
}

/** The enabled `react`, `node` or `rust` stacks no preset entry covers, in `config.stacks` order. */
export function unrecordedStacks(config) {
  const covered = new Set();
  for (const [name, entry] of Object.entries(config.presets ?? {})) {
    if (Object.hasOwn(PRESETS, name)) covered.add(PRESETS[name].stack);
    for (const s of entry.stacks ?? []) covered.add(s);
  }
  return config.stacks.filter((s) => PRESET_STACKS.includes(s) && !covered.has(s));
}

/** The session-context lines: the recorded choices, then one trigger line per unrecorded stack. */
export function presetContextLines(config) {
  const lines = [
    ...recordedChoiceLines(config),
    ...unrecordedStacks(config).map(
      (s) => `No recorded preset for stack ${s}: baton:spec and baton:init run the decision brief (templates/decision-brief.md) first.`,
    ),
  ];
  return lines.length ? ['', ...lines] : [];
}
