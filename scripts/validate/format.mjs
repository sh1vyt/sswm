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

function describeLocation(item, line, column) {
  return { filePath: item, line, column, severity: 'error', code: 'FORMAT_ERROR' };
}

export function checkJsonFormat(root, filePath) {
  const raw = readFileSync(resolve(root, filePath), 'utf8');
  if (raw.includes('\r\n')) {
    return [{ ...describeLocation(filePath, null, null), message: 'JSON file contains CRLF line endings' }];
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return [{ ...describeLocation(filePath, null, null), message: `Invalid JSON: ${error.message}` }];
  }
  const expected = `${JSON.stringify(parsed, null, JSON_INDENT)}\n`;
  if (raw !== expected) {
    return [{ ...describeLocation(filePath, null, null), message: 'JSON is not canonically formatted (2-space indent, LF, trailing newline)' }];
  }
  return [];
}

export function checkMarkdownFormat(root, filePath) {
  const raw = readFileSync(resolve(root, filePath), 'utf8');
  const issues = [];
  if (raw.includes('\r\n')) {
    issues.push({ ...describeLocation(filePath, null, null), message: 'Markdown file contains CRLF line endings' });
  }
  if (!raw.endsWith('\n')) {
    issues.push({ ...describeLocation(filePath, null, null), message: 'Markdown file missing trailing newline' });
  } else if (raw.endsWith('\n\n')) {
    issues.push({ ...describeLocation(filePath, null, null), message: 'Markdown file has extra trailing blank lines' });
  }
  return issues;
}

export function checkFormat(root, ciPolicy, { files = null } = {}) {
  const resolvedRoot = resolve(root);
  const targets = files ?? walkFiles(resolvedRoot, resolvedRoot);
  const issues = [];
  let checked = 0;
  for (const file of targets.sort()) {
    const full = resolve(resolvedRoot, file);
    if (file.split(sep).includes('tests') || file.startsWith(`tests${sep}`)) continue;
    if (!statSync(full).isFile()) continue;
    checked += 1;
    if (file.endsWith('.json')) issues.push(...checkJsonFormat(resolvedRoot, file));
    else if (file.endsWith('.md')) issues.push(...checkMarkdownFormat(resolvedRoot, file));
  }
  return {
    gate: 'format',
    passed: issues.length === 0,
    checked,
    issues,
    errors: issues,
    warnings: [],
  };
}
