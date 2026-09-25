import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  InventoryError,
  LEGACY_DIR,
  MANIFEST_PATH,
  buildManifest,
  summarize,
  validateManifest,
  verifyManifest,
} from './core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');

function isLegacyRootMarkdown(name) {
  return name.endsWith('.md') && name.includes('--') && !name.startsWith('.');
}

export function listRootMarkdown(root = REPO_ROOT) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isLegacyRootMarkdown(entry.name))
    .map((entry) => entry.name)
    .sort();
}

