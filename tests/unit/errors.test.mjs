import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SEVERITY_LEVELS,
  StructuredError,
  ValidationError,
  ValidationIssue,
  assertSeverity,
  compareIssues,
  formatIssue,
  formatIssues,
  toIssueJSON,
} from '../../src/core/errors/index.mjs';
import { PipelineError, assertNonEmptyString, assertObject, assertSafeBasename, assertStringArray } from '../../src/core/types.mjs';

test('assertSeverity accepts only known levels', () => {
  assert.deepEqual(SEVERITY_LEVELS, ['error', 'warning', 'info']);
  for (const level of SEVERITY_LEVELS) assert.equal(assertSeverity(level), level);
  assert.throws(() => assertSeverity('fatal'), TypeError);
  assert.throws(() => assertSeverity(null), TypeError);
});
