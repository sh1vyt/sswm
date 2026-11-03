/**
 * Structured error and diagnostic types for the content pipeline.
 *
 * Every diagnostic carries a stable machine-readable code, a severity level,
 * and an optional source location (file path, 1-based line/column, field).
 */

export const SEVERITY_LEVELS = Object.freeze(['error', 'warning', 'info']);

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };

export function assertSeverity(severity) {
  if (!SEVERITY_LEVELS.includes(severity)) {
    throw new TypeError(`Invalid severity: ${severity}`);
  }
  return severity;
}

export function compareIssues(a, b) {
  return (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3)
    || String(a.filePath ?? '').localeCompare(String(b.filePath ?? ''))
    || (a.line ?? 0) - (b.line ?? 0)
    || (a.column ?? 0) - (b.column ?? 0)
    || String(a.code).localeCompare(String(b.code))
    || String(a.field ?? '').localeCompare(String(b.field ?? ''));
}

/** A single location-aware diagnostic record. */
export class ValidationIssue {
  constructor({
    code,
    severity = 'error',
    message,
    filePath = null,
    line = null,
    column = null,
    field = null,
    value = null,
  } = {}) {
    if (typeof code !== 'string' || code.trim() === '') {
      throw new TypeError('ValidationIssue requires a non-empty code');
    }
    if (typeof message !== 'string' || message.trim() === '') {
      throw new TypeError('ValidationIssue requires a non-empty message');
    }
    this.code = code;
    this.severity = assertSeverity(severity);
    this.message = message;
    this.filePath = filePath;
    this.line = line;
    this.column = column;
    this.field = field;
    this.value = value;
  }

  get isFatal() {
    return this.severity === 'error';
  }

  toJSON() {
    return {
      severity: this.severity,
      code: this.code,
      message: this.message,
      ...(this.filePath === null ? {} : { filePath: this.filePath }),
      ...(this.line === null ? {} : { line: this.line }),
      ...(this.column === null ? {} : { column: this.column }),
      ...(this.field === null ? {} : { field: this.field }),
      ...(this.value === null ? {} : { value: this.value }),
    };
  }

  format() {
    const location = this.filePath ?? '<unknown>';
    const position = this.line === null
      ? (this.column === null ? '' : `:0:${this.column}`)
      : `:${this.line}${this.column === null ? '' : `:${this.column}`}`;
    const scope = this.field === null ? '' : ` [${this.field}]`;
    return `[${this.severity}] ${this.code} ${location}${position}${scope}: ${this.message}`;
  }
}
