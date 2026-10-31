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

/**
 * Deterministically scan a directory for legacy Markdown source files.
 * Returns absolute paths plus repository-root-relative POSIX paths.
 */
export function scanSources({
  input = '.',
  root = process.cwd(),
  extensions = ['.md'],
  ignore = DEFAULT_IGNORED_DIRS,
  requireLegacySeparator = true,
  recursive = false,
} = {}) {
  const rootPath = resolve(root);
  const basePath = isAbsolute(input) ? resolve(input) : resolve(rootPath, input);
  assertStringArray(extensions, 'extensions', 'INVALID_OPTIONS');
  assertStringArray(ignore, 'ignore', 'INVALID_OPTIONS');
  if (typeof requireLegacySeparator !== 'boolean') {
    throw new PipelineError('requireLegacySeparator must be a boolean', 'INVALID_OPTIONS');
  }

  let stat;
  try {
    stat = statSync(basePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new PipelineError(`Input path does not exist: ${basePath}`, 'INPUT_NOT_FOUND');
    }
    throw new PipelineError(`Cannot stat input path ${basePath}: ${error.message}`, 'INPUT_READ_ERROR');
  }
  if (stat.isFile()) {
    const filename = basePath.split(/[\\/]/).pop();
    if (!isLegacyFilename(filename, { requireLegacySeparator, extensions })) return [];
    return [makeSourceRecord(basePath, filename, rootPath)];
  }
  if (!stat.isDirectory()) {
    throw new PipelineError(`Input path is neither a file nor a directory: ${basePath}`, 'INVALID_INPUT_PATH');
  }

  const ignored = new Set(ignore);
  const found = [];
  const stack = [{ dir: basePath, depth: 0 }];
  while (stack.length > 0) {
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new PipelineError(`Cannot read directory ${dir}: ${error.message}`, 'INPUT_READ_ERROR');
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue;
        if (!recursive && depth > 0) continue;
        stack.push({ dir: fullPath, depth: depth + 1 });
      } else if (entry.isFile()) {
        if (!isLegacyFilename(entry.name, { requireLegacySeparator, extensions })) continue;
        found.push(makeSourceRecord(fullPath, entry.name, rootPath));
      }
    }
  }

  found.sort((a, b) => compareStrings(a.relativePath, b.relativePath) || compareStrings(a.filename, b.filename));
  return found;
}

function makeSourceRecord(absolutePath, filename, rootPath) {
  assertSafeBasename(filename);
  const rel = relative(rootPath, absolutePath);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new PipelineError(`Input file is outside root: ${absolutePath}`, 'UNSAFE_INPUT_PATH');
  }
  return {
    filename,
    basename: filename.slice(0, -3),
    relativePath: rel.split(sep).join(posix.sep),
    absolutePath,
  };
}
