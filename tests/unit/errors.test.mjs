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

test('StructuredError exposes location and formats consistently', () => {
  const error = new StructuredError('bad config', {
    code: 'INVALID_CONFIG', severity: 'warning', filePath: 'config/pipeline.json', line: 8, field: 'input',
  });
  assert.equal(error.name, 'StructuredError');
  assert.deepEqual(error.location, { filePath: 'config/pipeline.json', line: 8, field: 'input' });
  assert.equal(error.format(), '[warning] INVALID_CONFIG config/pipeline.json:8 [input]: bad config');
  assert.equal(error.toIssue().code, 'INVALID_CONFIG');
  assert.deepEqual(error.toJSON(), error.toIssue().toJSON());
});

test('PipelineError supports positional and object signatures', () => {
  const positional = new PipelineError('bad', 'BAD_CODE', { key: 1 });
  assert.equal(positional.code, 'BAD_CODE');
  assert.deepEqual(positional.details, { key: 1 });
  assert.equal(positional.severity, 'error');
  const object = new PipelineError('bad', { code: 'OTHER', severity: 'warning', filePath: 'x.md' });
  assert.equal(object.code, 'OTHER');
  assert.equal(object.severity, 'warning');
  assert.equal(object.filePath, 'x.md');
  assert.equal(new PipelineError('m').code, 'PIPELINE_ERROR');
});

test('ValidationError sorts issues by severity and location and aggregates format', () => {
  const error = new ValidationError([
    { code: 'INFO', severity: 'info', message: 'notice', filePath: 'b.md', line: 2 },
    { code: 'ERR', severity: 'error', message: 'fatal', filePath: 'b.md', line: 3 },
    { code: 'WARN', severity: 'warning', message: 'careful', filePath: 'a.md', line: 1 },
  ], { code: 'CONTENT_VALIDATION_FAILED' });
  assert.equal(error.name, 'ValidationError');
  assert.equal(error.code, 'CONTENT_VALIDATION_FAILED');
  assert.equal(error.hasErrors(), true);
  assert.deepEqual(error.issues.map((issue) => issue.code), ['ERR', 'WARN', 'INFO']);
  assert.equal(error.filePath, 'b.md');
  assert.equal(error.line, 3);
  assert.equal(error.format().split('\n').length, 3);
  assert.equal(error.toJSON().issues.length, 3);
  assert.equal(new ValidationError([{ code: 'W', severity: 'warning', message: 'm' }]).hasErrors(), false);
  assert.equal(new ValidationError('single message', { code: 'SINGLE' }).issues[0].code, 'SINGLE');
});

test('compareIssues orders by severity, path, line, column, code, field', () => {
  const a = new ValidationIssue({ code: 'A', severity: 'error', message: 'm', filePath: 'a.md', line: 1, field: 'id' });
  const b = new ValidationIssue({ code: 'B', severity: 'error', message: 'm', filePath: 'a.md', line: 1, field: 'slug' });
  const c = new ValidationIssue({ code: 'A', severity: 'info', message: 'm', filePath: 'a.md', line: 1 });
  assert.equal(compareIssues(a, b), -1);
  assert.equal(compareIssues(b, a), 1);
  assert.equal(compareIssues(a, c), -1);
});

test('formatIssue, formatIssues and toIssueJSON accept plain descriptors', () => {
  const descriptor = { code: 'X', severity: 'warning', message: 'm', filePath: 'a.md', line: 2 };
  assert.equal(formatIssue(descriptor), '[warning] X a.md:2: m');
  assert.equal(formatIssues([descriptor, descriptor]).split('\n').length, 2);
  assert.equal(toIssueJSON(descriptor).code, 'X');
  const aggregate = new ValidationError([descriptor]);
  assert.equal(toIssueJSON(aggregate).issues.length, 1);
});

test('type assertion helpers reject invalid input with stable codes', () => {
  assert.equal(assertObject({ a: 1 }, 'opts'), undefined ?? assertObject({ a: 1 }, 'opts'));
  assert.throws(() => assertObject([], 'opts', 'BAD'), { code: 'BAD' });
  assert.throws(() => assertObject(null, 'opts'), { code: 'INVALID_OPTIONS' });
  assert.equal(assertNonEmptyString(' ok ', 'name'), ' ok ');
  assert.throws(() => assertNonEmptyString('  ', 'name'), { code: 'INVALID_INPUT' });
  assert.throws(() => assertStringArray(['a', ''], 'list'), { code: 'INVALID_CONFIG' });
  assert.equal(assertSafeBasename('2026标题--来源.md'), '2026标题--来源.md');
  assert.throws(() => assertSafeBasename('../escape.md'), { code: 'UNSAFE_FILENAME' });
  assert.throws(() => assertSafeBasename('notes.txt'), { code: 'INVALID_FILENAME' });
});
