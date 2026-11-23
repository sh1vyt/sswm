/**
 * Shared fixture loader for unit tests.
 *
 * Every fixture is referenced by a stable relative path under `tests/fixtures/`
 * so that tests are independent of the process working directory.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = dirname(fileURLToPath(import.meta.url));
