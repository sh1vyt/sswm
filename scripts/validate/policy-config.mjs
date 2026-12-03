/**
 * Loader and strict type validation for config/ci-policy.json.
 */
import { readFileSync } from 'node:fs';
import { PipelineError, assertObject, assertStringArray } from '../../src/core/types.mjs';

export const DEFAULT_CI_POLICY_PATH = 'config/ci-policy.json';
export const CI_GATES = Object.freeze(['format', 'content', 'policy', 'tests', 'snapshot']);

function assertBoolean(value, name) {
  if (typeof value !== 'boolean') {
    throw new PipelineError(`${name} must be a boolean`, 'INVALID_CI_POLICY');
  }
  return value;
}

function assertNonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new PipelineError(`${name} must be a non-negative integer`, 'INVALID_CI_POLICY');
  }
  return value;
}

export function resolveCiPolicy(raw) {
  assertObject(raw, 'CI policy', 'INVALID_CI_POLICY');
  if (raw.version !== 1) {
    throw new PipelineError(`Unsupported CI policy version: ${raw.version}`, 'INVALID_CI_POLICY');
  }
  const pipeline = assertObject(raw.pipeline, 'ci.pipeline', 'INVALID_CI_POLICY');
  for (const key of ['configPath', 'validationRulesPath', 'policyConfigPath', 'snapshotPath']) {
    if (typeof pipeline[key] !== 'string' || pipeline[key].trim() === '') {
      throw new PipelineError(`ci.pipeline.${key} must be a non-empty string`, 'INVALID_CI_POLICY');
    }
  }
  assertStringArray(pipeline.testCommand, 'ci.pipeline.testCommand', 'INVALID_CI_POLICY');

  const gates = assertObject(raw.gates, 'ci.gates', 'INVALID_CI_POLICY');
  const normalizedGates = {};
  for (const gate of CI_GATES) {
    const def = assertObject(gates[gate], `ci.gates.${gate}`, 'INVALID_CI_POLICY');
    assertBoolean(def.enabled, `ci.gates.${gate}.enabled`);
    normalizedGates[gate] = { ...def };
  }
  const strict = assertObject(raw.strict, 'ci.strict', 'INVALID_CI_POLICY');
  assertBoolean(strict.enabled, 'ci.strict.enabled');
  assertBoolean(strict.failOnValidationError, 'ci.strict.failOnValidationError');
  assertBoolean(strict.failOnValidationWarning, 'ci.strict.failOnValidationWarning');
  assertBoolean(strict.failOnUnparseableFilename, 'ci.strict.failOnUnparseableFilename');

  const reviewQueue = assertObject(raw.reviewQueue, 'ci.reviewQueue', 'INVALID_CI_POLICY');
  const maxDocuments = assertNonNegativeInteger(reviewQueue.maxDocuments, 'ci.reviewQueue.maxDocuments');
  const maxQuarantined = assertNonNegativeInteger(reviewQueue.maxQuarantined, 'ci.reviewQueue.maxQuarantined');
  const maxFindings = assertNonNegativeInteger(reviewQueue.maxFindings, 'ci.reviewQueue.maxFindings');
  assertBoolean(reviewQueue.failOnOverflow, 'ci.reviewQueue.failOnOverflow');

  return {
    version: raw.version,
    pipeline: { ...pipeline },
    gates: normalizedGates,
    strict: { ...strict },
    reviewQueue: { ...reviewQueue, maxDocuments, maxQuarantined, maxFindings },
  };
}

export function loadCiPolicy(configPath = DEFAULT_CI_POLICY_PATH) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new PipelineError(`Cannot read CI policy at ${configPath}: ${error.message}`, 'CI_POLICY_READ_ERROR');
  }
  return resolveCiPolicy(raw);
}
