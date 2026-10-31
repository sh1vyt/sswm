import { readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import {
  PipelineError,
  assertObject,
  assertSafeBasename,
  assertStringArray,
  compareStrings,
} from '../types.mjs';

export const DEFAULT_IGNORED_DIRS = [
  '.git', 'node_modules', 'content', 'catalog', 'docs', 'scripts', 'reports', 'config',
];

export function loadPipelineConfig(configPath) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new PipelineError(
      `Cannot read pipeline config at ${configPath}: ${error.message}`,
      'CONFIG_READ_ERROR',
    );
  }
  return validatePipelineConfig(raw);
}

export function validatePipelineConfig(config) {
  assertObject(config, 'Pipeline config', 'INVALID_CONFIG');
  if (config.version !== 1) {
    throw new PipelineError(`Unsupported pipeline config version: ${config.version}`, 'UNSUPPORTED_CONFIG_VERSION');
  }
  assertObject(config.scanner, 'scanner config', 'INVALID_CONFIG');
  assertObject(config.parser, 'parser config', 'INVALID_CONFIG');
  assertObject(config.normalizer, 'normalizer config', 'INVALID_CONFIG');
  assertObject(config.catalog, 'catalog config', 'INVALID_CONFIG');
  assertStringArray(config.scanner.extensions, 'scanner.extensions');
  assertStringArray(config.scanner.ignore, 'scanner.ignore');
  assertStringArray(config.normalizer.highRiskSignals, 'normalizer.highRiskSignals');
  assertStringArray(config.normalizer.mediumRiskSignals, 'normalizer.mediumRiskSignals');
  if (typeof config.catalog.schemaVersion !== 'number' || !Number.isInteger(config.catalog.schemaVersion)) {
    throw new PipelineError('catalog.schemaVersion must be an integer', 'INVALID_CONFIG');
  }
  return config;
}

export function isLegacyFilename(filename, { requireLegacySeparator = true, extensions = ['.md'] } = {}) {
  assertSafeBasename(filename);
  const lower = filename.toLowerCase();
  if (!extensions.some((ext) => lower.endsWith(ext.toLowerCase()))) return false;
  if (requireLegacySeparator && !filename.includes('--')) return false;
  return true;
}
