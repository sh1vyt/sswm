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
