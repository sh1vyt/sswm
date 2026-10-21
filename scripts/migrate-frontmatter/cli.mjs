import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  InventoryError,
  LEGACY_DIR,
  MANIFEST_PATH,
  parseLegacyFilename,
  sha256,
  validateManifest,
} from '../inventory-legacy/core.mjs';
import {
  FrontmatterError,
  REPORT_PATH,
  assertSafeFilename,
  buildIssue,
  buildReport,
  deriveMetadata,
  parseFrontmatter,
  serializeFrontmatter,
  stripFrontmatter,
  validateReport,
} from './core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');

export function listRootMarkdown(root = REPO_ROOT) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md')
      && entry.name.includes('--') && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

export function listLegacyMarkdown(root = REPO_ROOT) {
  const dir = join(root, ...LEGACY_DIR.split('/'));
  let names;
  try {
    names = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => posix.join(LEGACY_DIR, entry.name))
    .sort();
}

