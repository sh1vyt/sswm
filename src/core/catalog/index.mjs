import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { PipelineError, assertNonNegativeInteger, assertObject, compareStrings } from '../types.mjs';

export const CATALOG_SCHEMA_VERSION = 1;
export const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;

export function resolveCatalogOptions(options = {}) {
  assertObject(options, 'Catalog options');
  const indent = options.indent ?? 2;
  if (!Number.isInteger(indent) || indent < 0 || indent > 8) {
    throw new PipelineError('catalog.indent must be an integer between 0 and 8', 'INVALID_OPTIONS');
  }
  return {
    schemaVersion: options.schemaVersion ?? CATALOG_SCHEMA_VERSION,
    indent,
    trailingNewline: options.trailingNewline ?? true,
  };
}

export function summarizeEntries(entries) {
  if (!Array.isArray(entries)) {
    throw new PipelineError('Catalog entries must be an array', 'INVALID_INPUT');
  }
  const byYear = {};
  const bySource = {};
  const byRiskLevel = {};
  const byStatus = {};
  let totalBytes = 0;
  let missingYear = 0;
  for (const entry of entries) {
    const year = entry.publishedYear === null ? 'unknown' : String(entry.publishedYear);
    byYear[year] = (byYear[year] ?? 0) + 1;
    bySource[entry.source] = (bySource[entry.source] ?? 0) + 1;
    byRiskLevel[entry.riskLevel] = (byRiskLevel[entry.riskLevel] ?? 0) + 1;
    byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1;
    totalBytes += entry.bytes;
    if (entry.publishedYear === null) missingYear += 1;
  }
  return {
    count: entries.length,
    totalBytes,
    missingYear,
    distinctSources: Object.keys(bySource).length,
    byYear,
    bySource,
    byRiskLevel,
    byStatus,
  };
}
