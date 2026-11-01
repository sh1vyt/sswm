/**
 * Shared error type and option validation helpers for the content pipeline.
 *
 * `PipelineError` remains backwards compatible with the positional
 * `(message, code, details)` signature while providing structured location
 * metadata via `StructuredError`.
 */
import { StructuredError } from './errors/index.mjs';

export class PipelineError extends StructuredError {
  constructor(message, code = 'PIPELINE_ERROR', details = undefined, options = {}) {
    const normalized = typeof code === 'object' && code !== null
      ? { code: code.code ?? 'PIPELINE_ERROR', ...code }
      : { code, details };
    super(message, {
      ...normalized,
      ...options,
      code: normalized.code,
      severity: options.severity ?? normalized.severity ?? 'error',
      details: options.details ?? normalized.details,
    });
  }
}

export { ValidationIssue, ValidationError, StructuredError } from './errors/index.mjs';

export function assertObject(value, name, code = 'INVALID_OPTIONS') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PipelineError(`${name} must be an object`, code);
  }
  return value;
}

export function assertNonEmptyString(value, name, code = 'INVALID_INPUT') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new PipelineError(`${name} must be a non-empty string`, code);
  }
  return value;
}

export function assertNonNegativeInteger(value, name, code = 'INVALID_INPUT') {
  if (!Number.isInteger(value) || value < 0) {
    throw new PipelineError(`${name} must be a non-negative integer`, code);
  }
  return value;
}

export function assertSafeBasename(basename) {
  assertNonEmptyString(basename, 'Filename', 'INVALID_FILENAME');
  if (basename.includes('/') || basename.includes('\\') || basename.includes('\0')) {
    throw new PipelineError(`Unsafe path separators in filename: ${basename}`, 'UNSAFE_FILENAME');
  }
  if (basename === '.' || basename === '..' || !basename.endsWith('.md')) {
    throw new PipelineError(`Expected a Markdown basename: ${basename}`, 'INVALID_FILENAME');
  }
  return basename;
}

export function assertStringArray(value, name, code = 'INVALID_CONFIG') {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item === '')) {
    throw new PipelineError(`${name} must be an array of non-empty strings`, code);
  }
  return value;
}

export function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
