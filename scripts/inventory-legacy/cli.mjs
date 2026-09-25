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

export function listLegacyFiles(root = REPO_ROOT) {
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

export function migrate({ root = REPO_ROOT, dryRun = false } = {}) {
  const filenames = listRootMarkdown(root);
  if (filenames.length === 0) {
    throw new InventoryError('No legacy Markdown files found in repository root', 'NO_SOURCE_FILES');
  }
  const targetDir = join(root, ...LEGACY_DIR.split('/'));
  const files = filenames.map((filename) => ({
    filename,
    content: readFileSync(join(root, filename), 'utf8'),
  }));
  const manifest = validateManifest(buildManifest(files));
  const summary = summarize(manifest);

  if (!dryRun) {
    mkdirSync(targetDir, { recursive: true });
    for (const entry of manifest.entries) {
      const destination = join(root, ...entry.path.split('/'));
      renameSync(join(root, entry.originalPath), destination);
    }
    const manifestFile = join(root, ...MANIFEST_PATH.split('/'));
    mkdirSync(dirname(manifestFile), { recursive: true });
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return { manifest, summary, dryRun, moved: filenames.length };
}
