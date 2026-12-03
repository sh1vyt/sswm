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

