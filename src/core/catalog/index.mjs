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

