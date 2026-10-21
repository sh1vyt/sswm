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

export function verify({ root = REPO_ROOT } = {}) {
  const paths = listLegacyMarkdown(root);
  const manifestIds = loadManifestIds(root);
  const manifestBodies = new Map();
  if (manifestIds) {
    for (const entry of JSON.parse(readFileSync(join(root, ...MANIFEST_PATH.split('/')), 'utf8')).entries) {
      manifestBodies.set(posix.join(LEGACY_DIR, entry.originalPath), entry.sha256);
    }
  }
  const errors = [];
  const ids = new Set();
  const slugs = new Set();
  const statuses = { archived: 0, review: 0, published: 0, draft: 0 };
  const riskLevels = { low: 0, medium: 0, high: 0 };

  for (const path of paths) {
    const content = readFileSync(join(root, ...path.split('/')), 'utf8');
    let parsed;
    try {
      parsed = parseFrontmatter(content);
    } catch (error) {
      errors.push(`${path}: ${error.code} - ${error.message}`);
      continue;
    }
    const { frontmatter, body } = parsed;
    if (ids.has(frontmatter.id)) errors.push(`Duplicate id ${frontmatter.id} at ${path}`);
    if (slugs.has(frontmatter.slug)) errors.push(`Duplicate slug ${frontmatter.slug} at ${path}`);
    ids.add(frontmatter.id);
    slugs.add(frontmatter.slug);
    statuses[frontmatter.status] += 1;
    riskLevels[frontmatter.risk_level] += 1;
    if (manifestIds && !manifestIds.has(frontmatter.legacy_path)) {
      errors.push(`Unknown legacy_path ${frontmatter.legacy_path} at ${path}`);
    }
    const expectedHash = manifestBodies.get(path);
    if (expectedHash && sha256(body) !== expectedHash) {
      errors.push(`Body drift at ${path}: expected sha256 ${expectedHash}, got ${sha256(body)}`);
    }
  }

  return {
    ok: errors.length === 0,
    checked: paths.length,
    statuses,
    riskLevels,
    errors,
  };
}

function printUsage() {
  console.log('Usage: node scripts/migrate-frontmatter/cli.mjs <migrate|verify|inspect> [--dry-run] [--json] [--root <dir>]');
}

function main(argv) {
  const command = argv[0];
  const rootIndex = argv.indexOf('--root');
  const root = rootIndex >= 0 && argv[rootIndex + 1] ? resolve(argv[rootIndex + 1]) : REPO_ROOT;
  const flags = new Set(argv.slice(1));
  const asJson = flags.has('--json');
  const output = (data) => {
    if (asJson) console.log(JSON.stringify(data, null, 2));
    else console.log(data);
  };

  if (flags.has('--help') || !command) {
    printUsage();
    return 0;
  }

  if (command === 'migrate') {
    const result = migrate({ root, dryRun: flags.has('--dry-run') });
    output(asJson ? result : {
      mode: result.dryRun ? 'dry-run' : 'migration',
      totalFiles: result.totalFiles,
      processed: result.processed,
      skipped: result.skipped,
      issuesByCode: result.report.counts.byCode,
      reportPath: result.reportPath,
    });
    return 0;
  }

  if (command === 'verify') {
    const result = verify({ root });
    output(asJson ? result : {
      ok: result.ok,
      checked: result.checked,
      statuses: result.statuses,
      riskLevels: result.riskLevels,
      errors: result.errors.slice(0, 20),
    });
    return result.ok ? 0 : 1;
  }

  if (command === 'inspect') {
    const filenames = listRootMarkdown(root);
    const preview = filenames.slice(0, 20).map((filename, index) => ({
      filename,
      content: readFileSync(join(root, filename), 'utf8'),
      sequence: index + 1,
    })).map(({ filename, content, sequence }) => deriveMetadata({ filename, content, sequence }).frontmatter);
    output(asJson ? { total: filenames.length, preview } : { total: filenames.length, sample: preview.slice(0, 3) });
    return 0;
  }

  throw new FrontmatterError(`Unknown command: ${command}`, 'UNKNOWN_COMMAND');
}

if (process.argv[1] && resolve(process.argv[1]).replace(/\\/g, sep) === fileURLToPath(import.meta.url).replace(/\\/g, sep)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`[migrate-frontmatter] ${error.code ?? 'ERROR'}: ${error.message}`);
    process.exitCode = 1;
  }
}
