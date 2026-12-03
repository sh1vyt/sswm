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

