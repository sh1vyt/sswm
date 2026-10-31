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

