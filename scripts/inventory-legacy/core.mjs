import { createHash } from 'node:crypto';
import { posix } from 'node:path';

export const MANIFEST_VERSION = 1;
export const LEGACY_DIR = 'content/legacy';
export const MANIFEST_PATH = 'content/manifest.json';
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const ID_PREFIX = 'L-';

export class InventoryError extends Error {
  constructor(message, code = 'INVENTORY_ERROR') {
    super(message);
    this.name = 'InventoryError';
    this.code = code;
  }
}

export function sha256(input) {
  if (typeof input !== 'string' && !Buffer.isBuffer(input) && !(input instanceof Uint8Array)) {
    throw new InventoryError('sha256 expects a string or byte buffer', 'INVALID_INPUT');
  }
  return createHash('sha256').update(input).digest('hex');
}

export function assertSafeFilename(filename) {
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new InventoryError('Filename must be a non-empty string', 'INVALID_FILENAME');
  }
  if (filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    throw new InventoryError(`Unsafe path separators in filename: ${filename}`, 'UNSAFE_FILENAME');
  }
  if (filename === '.' || filename === '..' || !filename.endsWith('.md')) {
    throw new InventoryError(`Expected a Markdown basename: ${filename}`, 'INVALID_FILENAME');
  }
  return filename;
}

export function parseLegacyFilename(filename) {
  assertSafeFilename(filename);
  const stem = filename.slice(0, -3);
  const parts = stem.split('--');
  if (parts.length !== 2 || parts[0].trim() === '' || parts[1].trim() === '') {
    throw new InventoryError(
      `Legacy filename must follow "<title>--<source>.md": ${filename}`,
      'INVALID_FILENAME_FORMAT',
    );
  }

  const [rawTitle, source] = parts;
  const yearMatch = rawTitle.match(/^((?:19|20)\d{2})(?:[\s：:｜|_·-]+)?/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  const title = (yearMatch ? rawTitle.slice(yearMatch[0].length) : rawTitle).trim();
  if (title === '') {
    throw new InventoryError(`Legacy filename has an empty title: ${filename}`, 'EMPTY_TITLE');
  }

  return { title, year, source: source.trim() };
}

export function extractBodyMetadata(content) {
  if (typeof content !== 'string') {
    throw new InventoryError('Body metadata requires string content', 'INVALID_INPUT');
  }
  const headingMatch = content.match(/<h1[^>]*>([^<]+)<\/h1>/i) ?? content.match(/^#\s+(.+)$/m);
  const timeMatch = content.match(
    /更新时间：(\d{4})年(\d{2})月(\d{2})日(\d{2})时(\d{2})分(\d{2})秒/,
  );
  let updatedAt = null;
  if (timeMatch) {
    const [, y, mo, d, h, mi, s] = timeMatch;
    updatedAt = `${y}-${mo}-${d}T${h}:${mi}:${s}+08:00`;
  }
  return {
    heading: headingMatch ? headingMatch[1].trim() : null,
    updatedAt,
  };
}

export function makeId(sequence) {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new InventoryError('Sequence must be a positive integer', 'INVALID_SEQUENCE');
  }
  return `${ID_PREFIX}${String(sequence).padStart(4, '0')}`;
}

export function buildEntry({ filename, content, sequence, originalPath = filename, path = posix.join(LEGACY_DIR, filename) }) {
  const safe = assertSafeFilename(filename);
  const parsed = parseLegacyFilename(safe);
  const buffer = Buffer.from(content, 'utf8');
  const body = extractBodyMetadata(content);
  return {
    id: makeId(sequence),
    sequence,
    originalPath,
    path,
    title: parsed.title,
    year: parsed.year,
    source: parsed.source,
    heading: body.heading,
    updatedAt: body.updatedAt,
    bytes: buffer.length,
    sha256: sha256(buffer),
  };
}

export function buildManifest(files, { generatedAt = new Date().toISOString(), algorithm = 'sha256' } = {}) {
  if (!Array.isArray(files)) {
    throw new InventoryError('files must be an array of { filename, content } records', 'INVALID_INPUT');
  }
  if (algorithm !== 'sha256') {
    throw new InventoryError(`Unsupported hash algorithm: ${algorithm}`, 'UNSUPPORTED_ALGORITHM');
  }
  const seen = new Set();
  const sorted = [...files].sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0));
  const entries = sorted.map((file, index) => {
    assertSafeFilename(file.filename);
    if (seen.has(file.filename)) {
      throw new InventoryError(`Duplicate filename: ${file.filename}`, 'DUPLICATE_FILENAME');
    }
    seen.add(file.filename);
    if (typeof file.content !== 'string') {
      throw new InventoryError(`Missing string content for ${file.filename}`, 'INVALID_INPUT');
    }
    return buildEntry({ filename: file.filename, content: file.content, sequence: index + 1 });
  });
  return {
    version: MANIFEST_VERSION,
    generatedAt,
    algorithm,
    corpus: 'legacy',
    count: entries.length,
    entries,
  };
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new InventoryError('Manifest must be an object', 'INVALID_MANIFEST');
  }
  if (manifest.version !== MANIFEST_VERSION) {
    throw new InventoryError(`Unsupported manifest version: ${manifest.version}`, 'UNSUPPORTED_VERSION');
  }
  if (manifest.algorithm !== 'sha256') {
    throw new InventoryError(`Unsupported manifest algorithm: ${manifest.algorithm}`, 'UNSUPPORTED_ALGORITHM');
  }
  if (!Array.isArray(manifest.entries)) {
    throw new InventoryError('Manifest entries must be an array', 'INVALID_MANIFEST');
  }
  if (manifest.count !== manifest.entries.length) {
    throw new InventoryError('Manifest count does not match entries length', 'COUNT_MISMATCH');
  }
  const ids = new Set();
  const paths = new Set();
  for (const [index, entry] of manifest.entries.entries()) {
    if (!entry || typeof entry !== 'object') {
      throw new InventoryError(`Entry ${index} is not an object`, 'INVALID_ENTRY');
    }
    if (entry.id !== makeId(index + 1) || entry.sequence !== index + 1) {
      throw new InventoryError(`Entry ${index} has inconsistent numbering`, 'INVALID_NUMBERING');
    }
    if (ids.has(entry.id) || paths.has(entry.path)) {
      throw new InventoryError(`Duplicate id or path at entry ${entry.id}`, 'DUPLICATE_ENTRY');
    }
    ids.add(entry.id);
    paths.add(entry.path);
    if (typeof entry.sha256 !== 'string' || !SHA256_PATTERN.test(entry.sha256)) {
      throw new InventoryError(`Invalid sha256 format for ${entry.id}`, 'INVALID_CHECKSUM');
    }
    if (!Number.isInteger(entry.bytes) || entry.bytes < 0) {
      throw new InventoryError(`Invalid byte length for ${entry.id}`, 'INVALID_SIZE');
    }
    assertSafeFilename(entry.originalPath);
    if (!entry.path.startsWith(`${LEGACY_DIR}/`) || entry.path !== `${LEGACY_DIR}/${entry.originalPath}`) {
      throw new InventoryError(`Unexpected target path for ${entry.id}: ${entry.path}`, 'INVALID_PATH');
    }
    const parsed = parseLegacyFilename(entry.originalPath);
    if (entry.title !== parsed.title || entry.year !== parsed.year || entry.source !== parsed.source) {
      throw new InventoryError(`Filename-derived metadata mismatch for ${entry.id}`, 'METADATA_MISMATCH');
    }
  }
  return manifest;
}

export function verifyManifest(manifest, readFile, actualPaths = null) {
  validateManifest(manifest);
  const errors = [];
  const expectedPaths = new Set(manifest.entries.map((entry) => entry.path));

  if (actualPaths) {
    for (const path of actualPaths) {
      if (!expectedPaths.has(path)) {
        errors.push(`Unexpected file in ${LEGACY_DIR}: ${path}`);
      }
    }
    for (const path of expectedPaths) {
      if (!actualPaths.includes(path)) {
        errors.push(`Missing file in ${LEGACY_DIR}: ${path}`);
      }
    }
  }

  for (const entry of manifest.entries) {
    let buffer;
    try {
      buffer = readFile(entry.path);
    } catch (error) {
      errors.push(`Cannot read ${entry.path}: ${error.message}`);
      continue;
    }
    const digest = sha256(buffer);
    if (digest !== entry.sha256) {
      errors.push(`Checksum mismatch for ${entry.path}: expected ${entry.sha256}, got ${digest}`);
    }
    if (buffer.length !== entry.bytes) {
      errors.push(`Size mismatch for ${entry.path}: expected ${entry.bytes}, got ${buffer.length}`);
    }
    try {
      const body = extractBodyMetadata(buffer.toString('utf8'));
      if (body.heading !== entry.heading || body.updatedAt !== entry.updatedAt) {
        errors.push(`Body metadata mismatch for ${entry.path}`);
      }
    } catch (error) {
      errors.push(`Cannot decode ${entry.path} as UTF-8: ${error.message}`);
    }
  }

  return { ok: errors.length === 0, checked: manifest.entries.length, errors };
}

export function summarize(manifest) {
  validateManifest(manifest);
  const byYear = {};
  const bySource = {};
  let totalBytes = 0;
  let missingYear = 0;
  let updatedAtCount = 0;
  for (const entry of manifest.entries) {
    const year = entry.year === null ? 'unknown' : String(entry.year);
    byYear[year] = (byYear[year] ?? 0) + 1;
    if (entry.year === null) missingYear += 1;
    bySource[entry.source] = (bySource[entry.source] ?? 0) + 1;
    totalBytes += entry.bytes;
    if (entry.updatedAt) updatedAtCount += 1;
  }
  return {
    count: manifest.count,
    totalBytes,
    byYear,
    bySource,
    distinctSources: Object.keys(bySource).length,
    missingYear,
    updatedAtCount,
  };
}
