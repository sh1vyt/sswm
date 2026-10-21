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

function loadManifestIds(root) {
  try {
    const raw = JSON.parse(readFileSync(join(root, ...MANIFEST_PATH.split('/')), 'utf8'));
    validateManifest(raw);
    return new Map(raw.entries.map((entry) => [entry.originalPath, entry.id]));
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'MANIFEST_READ_ERROR') return null;
    throw error;
  }
}

export function migrate({ root = REPO_ROOT, dryRun = false, currentYear = new Date().getFullYear() } = {}) {
  const filenames = listRootMarkdown(root);
  if (filenames.length === 0) {
    throw new FrontmatterError('No legacy Markdown files found in repository root', 'NO_SOURCE_FILES');
  }
  const manifestIds = loadManifestIds(root);
  const issues = [];
  const skipped = [];
  const outputs = [];
  let sequence = 0;

  for (const filename of filenames) {
    try {
      assertSafeFilename(filename);
      parseLegacyFilename(filename);
    } catch (error) {
      const code = error instanceof InventoryError ? error.code : 'INVALID_FILENAME';
      issues.push(buildIssue(filename, 'legacy_path', code, 'error', error.message));
      skipped.push({ legacy_path: filename, reason: code });
      continue;
    }

    sequence += 1;
    const content = readFileSync(join(root, filename), 'utf8');
    const id = manifestIds?.get(filename) ?? `L-${String(sequence).padStart(4, '0')}`;
    const derived = deriveMetadata({ filename, content, sequence, id, currentYear });
    const target = posix.join(LEGACY_DIR, filename);
    const targetFile = join(root, ...target.split('/'));
    let existingState = 'absent';

    try {
      const existing = readFileSync(targetFile, 'utf8');
      try {
        parseFrontmatter(existing);
        existingState = 'migrated';
      } catch (error) {
        existingState = 'invalid';
        issues.push(buildIssue(
          filename, 'frontmatter', 'FRONTMATTER_INVALID', 'error',
          `Existing target has invalid frontmatter: ${error.message}`,
          { code: error.code },
        ));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    if (existingState !== 'absent') {
      const reason = existingState === 'invalid' ? 'FRONTMATTER_INVALID' : 'ALREADY_MIGRATED';
      skipped.push({ legacy_path: filename, reason });
      issues.push(...derived.issues);
      continue;
    }

    issues.push(...derived.issues);
    outputs.push({
      path: target,
      legacy_path: filename,
      content: `${serializeFrontmatter(derived.frontmatter)}${content}`,
      frontmatter: derived.frontmatter,
    });
  }

  const report = buildReport({
    totalFiles: filenames.length,
    processed: outputs.length,
    skipped,
    issues,
  });
  validateReport(report);

  if (!dryRun) {
    const targetDir = join(root, ...LEGACY_DIR.split('/'));
    mkdirSync(targetDir, { recursive: true });
    for (const output of outputs) {
      writeFileSync(join(root, ...output.path.split('/')), output.content, 'utf8');
    }
    const reportFile = join(root, ...REPORT_PATH.split('/'));
    mkdirSync(dirname(reportFile), { recursive: true });
    writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  return {
    dryRun,
    totalFiles: filenames.length,
    processed: outputs.length,
    skipped: skipped.length,
    report,
    reportPath: REPORT_PATH,
    entries: outputs.map(({ frontmatter, path }) => ({ path, frontmatter })),
  };
}
