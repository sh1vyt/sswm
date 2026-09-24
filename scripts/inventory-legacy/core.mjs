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
