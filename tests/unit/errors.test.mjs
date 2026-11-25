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

test('ValidationIssue requires code, message and valid severity', () => {
  assert.throws(() => new ValidationIssue({ code: '', message: 'x' }), TypeError);
  assert.throws(() => new ValidationIssue({ code: 'X', message: '  ' }), TypeError);
  assert.throws(() => new ValidationIssue({ code: 'X', message: 'm', severity: 'critical' }), TypeError);
  const issue = new ValidationIssue({ code: 'EMPTY_FILE', message: 'empty', filePath: 'a.md', line: 3, column: 5, field: 'body' });
  assert.equal(issue.isFatal, true);
  assert.equal(new ValidationIssue({ code: 'X', message: 'x', severity: 'info' }).isFatal, false);
});

test('ValidationIssue.format renders location, position and field', () => {
  const issue = new ValidationIssue({
    code: 'BROKEN_RELATIVE_LINK',
    message: 'missing target',
    filePath: 'docs/a.md',
    line: 4,
    column: 7,
    field: 'body',
  });
  assert.equal(issue.format(), '[error] BROKEN_RELATIVE_LINK docs/a.md:4:7 [body]: missing target');
  const noLine = new ValidationIssue({ code: 'X', message: 'm', column: 2 });
  assert.equal(noLine.format(), '[error] X <unknown>:0:2: m');
  const plain = new ValidationIssue({ code: 'X', message: 'm' });
  assert.equal(plain.format(), '[error] X <unknown>: m');
});

test('ValidationIssue.toJSON omits null locations', () => {
  const issue = new ValidationIssue({ code: 'X', message: 'm', filePath: 'a.md', value: 42 });
  assert.deepEqual(issue.toJSON(), {
    severity: 'error', code: 'X', message: 'm', filePath: 'a.md', value: 42,
  });
});
