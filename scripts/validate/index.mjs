#!/usr/bin/env node
/**
 * CI validation entry point: format, content boundary checks, policy evaluation
 * and unit tests. Produces a structured report with stable gate identifiers.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PipelineError, assertObject } from '../../src/core/types.mjs';
import { loadValidationRules, validateContent } from '../../src/core/validation/index.mjs';
import { loadPolicyConfig } from '../../src/core/policy/rules.mjs';
import { evaluatePolicy } from '../../src/core/policy/index.mjs';
import { DEFAULT_CI_POLICY_PATH, loadCiPolicy } from './policy-config.mjs';
import { checkFormat } from './format.mjs';

const __dirname = dirnameOf(import.meta.url);
export { DEFAULT_CI_POLICY_PATH };

function dirnameOf(url) {
  return resolve(fileURLToPath(url), '..');
}

export const DEFAULT_ROOT = resolve(__dirname, '..', '..');

function assertPositiveOrZeroInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new PipelineError(`${name} must be a non-negative integer`, 'INVALID_CI_POLICY');
  }
  return value;
}

export function loadCiPolicyConfig(root = DEFAULT_ROOT, configPath = DEFAULT_CI_POLICY_PATH) {
  return loadCiPolicy(isAbsolute(configPath) ? configPath : resolve(root, configPath));
}

export function collectLegacyMarkdown(root, { input = '.', ignore = [] } = {}) {
  const target = isAbsolute(input) ? input : resolve(root, input);
  return readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name.includes('--'))
    .map((entry) => entry.name)
    .filter((name) => !ignore.some((dir) => name.startsWith(`${dir}${sep}`) || name === dir))
    .sort()
    .map((name) => relative(root, resolve(target, name)));
}

export function validateFormatting(root, ciPolicy) {
  return checkFormat(root, ciPolicy);
}

export function validateContentCorpus(root, ciPolicy, { files = null } = {}) {
  const pipelinePath = resolve(root, ciPolicy.pipeline.configPath);
  const pipeline = JSON.parse(readFileSync(pipelinePath, 'utf8'));
  const rulesPath = resolve(root, ciPolicy.pipeline.validationRulesPath);
  const rules = loadValidationRules(rulesPath, { root });
  const targets = files ?? collectLegacyMarkdown(root, {
    input: pipeline.input ?? '.',
    ignore: pipeline.scanner?.ignore ?? [],
  });
  const issues = [];
  let checked = 0;
  for (const relativePath of targets) {
    const absolutePath = resolve(root, relativePath);
    const content = readFileSync(absolutePath);
    const result = validateContent({
      relativePath,
      absolutePath,
      content,
      baseDir: root,
      root,
      rules,
    });
    checked += 1;
    for (const issue of result.issues ?? []) {
      issues.push(issue);
    }
  }
  const errors = issues.filter((issue) => issue.severity === 'error' || issue.isFatal);
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  return {
    gate: 'content',
    passed: errors.length === 0 && (!ciPolicy.strict.failOnValidationWarning || warnings.length === 0),
    checked,
    errors,
    warnings,
    issues,
  };
}

export function validatePolicyCorpus(root, ciPolicy, { files = null } = {}) {
  const pipelinePath = resolve(root, ciPolicy.pipeline.configPath);
  const pipeline = JSON.parse(readFileSync(pipelinePath, 'utf8'));
  const policyPath = resolve(root, ciPolicy.pipeline.policyConfigPath);
  const policyConfig = loadPolicyConfig(policyPath);
  const targets = files ?? collectLegacyMarkdown(root, {
    input: pipeline.input ?? '.',
    ignore: pipeline.scanner?.ignore ?? [],
  });
  const results = targets.map((relativePath) => ({
    relativePath,
    content: readFileSync(resolve(root, relativePath), 'utf8'),
  }));
  const evaluation = evaluatePolicy(results, { config: policyConfig, root });
  const reviewQueue = evaluation.reviewQueue ?? [];
  const quarantined = evaluation.quarantine ?? reviewQueue.filter((item) => item.action === 'quarantine');
  const limits = ciPolicy.reviewQueue;
  const limitErrors = [];
  const checkLimit = (label, count, max) => {
    const ceiling = assertPositiveOrZeroInteger(max, `reviewQueue.${label}`);
    if (count > ceiling) {
      limitErrors.push(`${label} exceeded threshold: ${count} > ${ceiling}`);
    }
  };
  if (limits.failOnOverflow !== false) {
    checkLimit('maxDocuments', reviewQueue.length, limits.maxDocuments);
    checkLimit('maxQuarantined', quarantined.length, limits.maxQuarantined);
    checkLimit('maxFindings', evaluation.findings.length, limits.maxFindings);
  }
  return {
    gate: 'policy',
    passed: limitErrors.length === 0,
    ...evaluation,
    reviewQueue,
    quarantined,
    limitErrors,
  };
}

export function runUnitTests(root, ciPolicy, { spawn = spawnSync } = {}) {
  const [command, ...args] = ciPolicy.pipeline.testCommand;
  const result = spawn(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  return {
    gate: 'tests',
    passed: result.status === 0,
    command: ciPolicy.pipeline.testCommand.join(' '),
    status: result.status,
    output: output.slice(-4000),
  };
}

export function runValidation(root = DEFAULT_ROOT, {
  ciPolicy = null,
  configPath = DEFAULT_CI_POLICY_PATH,
  gates = null,
  files = null,
  spawn = spawnSync,
} = {}) {
  assertObject({ root }, 'Validation options');
  const resolvedRoot = resolve(root);
  const policy = ciPolicy ?? loadCiPolicyConfig(resolvedRoot, configPath);
  const selected = new Set(gates ?? ['format', 'content', 'policy', 'tests']);
  const report = {
    schemaVersion: 1,
    passed: true,
    gates: [],
  };
  const add = (result, enabled) => {
    if (!enabled) return;
    report.gates.push(result);
    if (!result.passed) report.passed = false;
  };
  if (selected.has('format')) {
    const enabled = policy.gates.format.enabled !== false;
    add(validateFormatting(resolvedRoot, policy), enabled);
  }
  if (selected.has('content')) {
    const enabled = policy.gates.content.enabled !== false;
    add(validateContentCorpus(resolvedRoot, policy, { files }), enabled);
  }
  if (selected.has('policy')) {
    const enabled = policy.gates.policy.enabled !== false;
    add(validatePolicyCorpus(resolvedRoot, policy, { files }), enabled);
  }
  if (selected.has('tests')) {
    const enabled = policy.gates.tests.enabled !== false;
    add(runUnitTests(resolvedRoot, policy, { spawn }), enabled);
  }
  return report;
}

export function summarizeReport(report) {
  return report.gates.map((gate) => {
    const detail = [];
    if (gate.checked !== undefined) detail.push(`${gate.checked} files`);
    if (gate.errors?.length) detail.push(`${gate.errors.length} errors`);
    if (gate.warnings?.length) detail.push(`${gate.warnings.length} warnings`);
    if (gate.issues?.length && gate.errors === undefined) detail.push(`${gate.issues.length} issues`);
    if (gate.limitErrors?.length) detail.push(gate.limitErrors.join('; '));
    if (gate.status !== undefined) detail.push(`exit ${gate.status}`);
    return `[${gate.passed ? 'PASS' : 'FAIL'}] ${gate.gate}${detail.length ? `: ${detail.join(', ')}` : ''}`;
  });
}

export function main(argv = process.argv.slice(2), { stdout = console.log, stderr = console.error } = {}) {
  let root = DEFAULT_ROOT;
  let configPath = DEFAULT_CI_POLICY_PATH;
  let gates = null;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      stdout([
        'Usage: node scripts/validate/index.mjs [options]',
        '',
        'Options:',
        '  --root <path>     Repository root (default: repository checkout)',
        '  --config <path>   CI policy config (default: config/ci-policy.json)',
        '  --gates <list>    Comma-separated gates: format,content,policy,tests',
      ].join('\n'));
      return 0;
    }
    const match = token.match(/^--(root|config|gates)(?:=(.*))?$/);
    if (!match) {
      stderr(`[validate] Unknown argument: ${token}`);
      return 1;
    }
    const [, key, inline] = match;
    const value = inline ?? argv[++index];
    if (value === undefined || value.startsWith('--')) {
      stderr(`[validate] Missing value for --${key}`);
      return 1;
    }
    if (key === 'root') root = resolve(value);
    else if (key === 'config') configPath = value;
    else gates = value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  try {
    const report = runValidation(root, { configPath, gates });
    for (const line of summarizeReport(report)) stdout(line);
    if (!report.passed) {
      for (const gate of report.gates.filter((item) => !item.passed)) {
        if (gate.limitErrors?.length) gate.limitErrors.forEach((msg) => stderr(`[validate] ${msg}`));
        if (gate.output) stderr(gate.output);
      }
    }
    return report.passed ? 0 : 1;
  } catch (error) {
    stderr(`[validate] ${error.code ?? 'VALIDATION_ERROR'}: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
