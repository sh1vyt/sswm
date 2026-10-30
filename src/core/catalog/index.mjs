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

export function buildCatalog(entries, { options = {}, generatedAt = null } = {}) {
  if (!Array.isArray(entries)) {
    throw new PipelineError('buildCatalog requires an array of entries', 'INVALID_INPUT');
  }
  const opts = resolveCatalogOptions(options);
  const ordered = [...entries].sort((a, b) =>
    compareStrings(a.legacyPath, b.legacyPath) || a.sequence - b.sequence);
  const seenIds = new Set();
  const seenSlugs = new Set();
  const seenPaths = new Set();
  for (const entry of ordered) {
    if (!entry || typeof entry !== 'object') {
      throw new PipelineError('Catalog entry must be an object', 'INVALID_ENTRY');
    }
    if (seenIds.has(entry.id) || seenSlugs.has(entry.slug) || seenPaths.has(entry.legacyPath)) {
      throw new PipelineError(`Duplicate catalog entry: ${entry.id}`, 'DUPLICATE_ENTRY');
    }
    seenIds.add(entry.id);
    seenSlugs.add(entry.slug);
    seenPaths.add(entry.legacyPath);
    if (typeof entry.sha256 !== 'string' || !CHECKSUM_PATTERN.test(entry.sha256)) {
      throw new PipelineError(`Invalid checksum for ${entry.id}`, 'INVALID_CHECKSUM');
    }
    assertNonNegativeInteger(entry.bytes, `bytes for ${entry.id}`, 'INVALID_SIZE');
  }
  const catalog = {
    schemaVersion: opts.schemaVersion,
    ...(generatedAt === null ? {} : { generatedAt }),
    deterministic: true,
    count: ordered.length,
    summary: summarizeEntries(ordered),
    entries: ordered.map((entry) => ({
      id: entry.id,
      sequence: entry.sequence,
      slug: entry.slug,
      title: entry.title,
      source: entry.source,
      publishedYear: entry.publishedYear,
      yearSource: entry.yearSource,
      heading: entry.heading,
      updatedAt: entry.updatedAt,
      status: entry.status,
      riskLevel: entry.riskLevel,
      hasExternalLink: entry.hasExternalLink,
      legacyPath: entry.legacyPath,
      bytes: entry.bytes,
      sha256: entry.sha256,
      issues: entry.issues ?? [],
    })),
  };
  return catalog;
}

export function serializeCatalog(catalog, options = {}) {
  assertObject(catalog, 'Catalog', 'INVALID_CATALOG');
  const opts = resolveCatalogOptions(options);
  const body = JSON.stringify(catalog, null, opts.indent);
  return opts.trailingNewline ? `${body}\n` : body;
}

export function writeCatalog(catalog, outputPath, options = {}) {
  if (typeof outputPath !== 'string' || outputPath.trim() === '') {
    throw new PipelineError('Output path must be a non-empty string', 'INVALID_OUTPUT');
  }
  const target = isAbsolute(outputPath) ? outputPath : resolve(outputPath);
  const contents = serializeCatalog(catalog, options);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents, 'utf8');
  return target;
}
