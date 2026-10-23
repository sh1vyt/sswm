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
