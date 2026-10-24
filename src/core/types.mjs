/**
 * Shared error type and option validation helpers for the content pipeline.
 */

export class PipelineError extends Error {
  constructor(message, code = 'PIPELINE_ERROR', details = undefined) {
    super(message);
    this.name = 'PipelineError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function assertObject(value, name, code = 'INVALID_OPTIONS') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PipelineError(`${name} must be an object`, code);
  }
  return value;
}

