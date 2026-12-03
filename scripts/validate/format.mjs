/**
 * Format gate: verify all JSON configs are valid and canonically indented,
 * and Markdown documentation files end with exactly one LF newline without CRLF.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const JSON_INDENT = 2;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'catalog', 'reports']);

function walkFiles(root, dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name) || entry.name === 'tests') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(root, full, files);
    else if (entry.isFile()) files.push(relative(root, full));
  }
  return files;
}
