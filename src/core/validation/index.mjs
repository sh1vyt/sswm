/**
 * Boundary validation for legacy Markdown content, frontmatter and catalog entries.
 *
 * All checks accumulate structured `ValidationIssue` objects with filePath, line,
 * column, field, severity and stable code. Nothing fails silently.
 */
import { existsSync, lstatSync } from 'node:fs';
import { dirname, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import { ValidationIssue, ValidationError, compareIssues } from '../errors/index.mjs';
import { PipelineError, assertObject, assertSafeBasename } from '../types.mjs';
import { resolveValidationRules, loadValidationRules, severityFor } from './rules.mjs';

export { resolveValidationRules, loadValidationRules, severityFor, DEFAULT_VALIDATION_RULES } from './rules.mjs';
export { ValidationIssue, ValidationError } from '../errors/index.mjs';

const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
const VALID_ID = /^(?:L|C)-[0-9]{4,}$/;

/** Decode raw bytes as strict UTF-8 and report the exact byte offset of invalid sequences. */
export function decodeUtf8(buffer, { filePath = '<unknown>', code = 'INVALID_UTF8' } = {}) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    } catch {
      // Calculate the 1-based line/column of the first malformed byte sequence.
      let offset = 0;
      while (offset < data.length) {
        const first = data[offset];
        let length = 1;
        if (first >= 0xC2 && first <= 0xDF) length = 2;
        else if (first >= 0xE0 && first <= 0xEF) length = 3;
        else if (first >= 0xF0 && first <= 0xF4) length = 4;
        else if (first < 0x80) length = 1;
        let valid = first < 0x80 || (first >= 0xC2 && first <= 0xF4);
        if (valid && offset + length > data.length) valid = false;
        if (valid && length >= 2) {
          for (let index = 1; index < length; index += 1) {
            if ((data[offset + index] & 0xC0) !== 0x80) valid = false;
          }
        }
        if (valid && length === 3 && first === 0xE0 && data[offset + 1] < 0xA0) valid = false;
        if (valid && length === 3 && first === 0xED && data[offset + 1] >= 0xA0) valid = false;
        if (valid && length === 4 && first === 0xF0 && data[offset + 1] < 0x90) valid = false;
        if (valid && length === 4 && first === 0xF4 && data[offset + 1] >= 0x90) valid = false;
        if (!valid) {
          const prefix = data.subarray(0, offset).toString('utf8');
          const lines = prefix.split(/\r\n|\n|\r/);
          const line = lines.length;
          const column = lines[lines.length - 1].length + 1;
          const badHex = data.subarray(offset, Math.min(offset + length, data.length)).toString('hex');
          throw new ValidationError([new ValidationIssue({
            code,
            severity: 'error',
            message: `Invalid UTF-8 byte sequence 0x${badHex} at byte offset ${offset}`,
            filePath,
            line,
            column,
          })]);
        }
        offset += length;
      }
      return data.toString('utf8');
    }
  }
  return data.toString('utf8');
}

/** Map a character offset within text to a 1-based line and column. */
export function positionAt(text, offset) {
  const prefix = text.slice(0, Math.max(0, offset));
  const lines = prefix.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/**
 * Parse the YAML-subset frontmatter block described in docs/content-schema.md.
 * Returns { frontmatter, body, bodyStartLine, issues }.
 */
export function parseFrontmatter(content, { filePath = '<unknown>', rules = resolveValidationRules() } = {}) {
  const lines = content.split(/\r\n|\n|\r/);
  const delimiter = rules.frontmatter.delimiter;
  const issues = [];
  if (lines[0] !== delimiter) {
    issues.push(new ValidationIssue({
      code: 'MALFORMED_FRONTMATTER',
      severity: severityFor(rules, 'MALFORMED_FRONTMATTER'),
      message: `Frontmatter must start with "${delimiter}" on line 1`,
      filePath,
      line: 1,
      column: 1,
      field: 'frontmatter',
    }));
    return { frontmatter: null, body: content, bodyStartLine: 1, issues };
  }
  const endIndex = lines.findIndex((line, index) => index > 0 && line === delimiter);
  if (endIndex === -1) {
    issues.push(new ValidationIssue({
      code: 'MALFORMED_FRONTMATTER',
      severity: severityFor(rules, 'MALFORMED_FRONTMATTER'),
      message: `Unterminated frontmatter: missing closing "${delimiter}"`,
      filePath,
      line: lines.length,
      column: 1,
      field: 'frontmatter',
    }));
    return { frontmatter: null, body: content, bodyStartLine: lines.length, issues };
  }
  const frontmatter = {};
  const allowed = new Set(rules.frontmatter.requiredFields);
  for (let index = 1; index < endIndex; index += 1) {
    const raw = lines[index];
    const line = index + 1;
    if (raw.trim() === '') continue;
    const match = raw.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
    if (!match) {
      issues.push(new ValidationIssue({
        code: 'MALFORMED_FRONTMATTER',
        severity: severityFor(rules, 'MALFORMED_FRONTMATTER'),
        message: `Malformed frontmatter line: ${raw.slice(0, 80)}`,
        filePath,
        line,
        column: 1,
        field: 'frontmatter',
      }));
      continue;
    }
    const [, key, rawValue] = match;
    if (!allowed.has(key)) {
      issues.push(new ValidationIssue({
        code: 'UNKNOWN_FRONTMATTER_FIELD',
        severity: severityFor(rules, 'UNKNOWN_FRONTMATTER_FIELD'),
        message: `Unknown frontmatter field: ${key}`,
        filePath,
        line,
        column: 1,
        field: key,
      }));
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(frontmatter, key)) {
      issues.push(new ValidationIssue({
        code: 'DUPLICATE_FRONTMATTER_FIELD',
        severity: 'error',
        message: `Duplicate frontmatter field: ${key}`,
        filePath,
        line,
        column: 1,
        field: key,
      }));
      continue;
    }
    const value = rawValue.trim();
    if (value === 'null') frontmatter[key] = null;
    else if (/^-?\d+$/.test(value)) frontmatter[key] = Number(value);
    else frontmatter[key] = value.replace(/^["']|["']$/g, '');
  }
  for (const key of rules.frontmatter.requiredFields) {
    if (!Object.prototype.hasOwnProperty.call(frontmatter, key)) {
      issues.push(new ValidationIssue({
        code: 'MISSING_FRONTMATTER_FIELD',
        severity: 'error',
        message: `Missing required frontmatter field: ${key}`,
        filePath,
        line: endIndex + 1,
        column: 1,
        field: key,
      }));
    }
  }
  const body = lines.slice(endIndex + 1).join('\n');
  return { frontmatter, body, bodyStartLine: endIndex + 2, issues };
}

function validateFrontmatterValues(frontmatter, { filePath, rules, issues }) {
  const fm = rules.frontmatter;
  if (!frontmatter) return;
  const id = frontmatter.id;
  if (typeof id !== 'string' || !VALID_ID.test(id) || id.length > rules.limits.maxIdLength) {
    issues.push(new ValidationIssue({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Invalid frontmatter id: ${String(id)}`,
      filePath,
      line: 2,
      field: 'id',
      value: id,
    }));
  }
  const slug = frontmatter.slug;
  if (typeof slug !== 'string' || !new RegExp(fm.slugPattern).test(slug) || slug.length > rules.limits.maxSlugLength) {
    issues.push(new ValidationIssue({
      code: 'INVALID_SLUG',
      severity: 'error',
      message: `Invalid frontmatter slug: ${String(slug)}`,
      filePath,
      line: 2,
      field: 'slug',
      value: slug,
    }));
  }
  const year = frontmatter.published_year;
  if (year !== null && (!Number.isInteger(year) || year < rules.limits.minYear || year > rules.limits.maxYear)) {
    issues.push(new ValidationIssue({
      code: 'INVALID_YEAR',
      severity: severityFor(rules, 'INVALID_YEAR'),
      message: `Invalid published_year: ${String(year)} (expected ${rules.limits.minYear}..${rules.limits.maxYear} or null)`,
      filePath,
      line: 2,
      field: 'published_year',
      value: year,
    }));
  }
  if (!fm.statusEnum.includes(frontmatter.status)) {
    issues.push(new ValidationIssue({
      code: 'INVALID_STATUS',
      severity: 'error',
      message: `Invalid status: ${String(frontmatter.status)}`,
      filePath,
      line: 2,
      field: 'status',
      value: frontmatter.status,
    }));
  }
  if (!fm.riskLevelEnum.includes(frontmatter.risk_level)) {
    issues.push(new ValidationIssue({
      code: 'INVALID_RISK_LEVEL',
      severity: 'error',
      message: `Invalid risk_level: ${String(frontmatter.risk_level)}`,
      filePath,
      line: 2,
      field: 'risk_level',
      value: frontmatter.risk_level,
    }));
  }
  for (const [field, max] of [['title', rules.limits.maxTitleLength], ['source', rules.limits.maxSourceLength], ['legacy_title', rules.limits.maxTitleLength + 100]]) {
    const value = frontmatter[field];
    if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
      issues.push(new ValidationIssue({
        code: 'INVALID_FRONTMATTER_VALUE',
        severity: 'error',
        message: `Field ${field} must be a non-empty string of at most ${max} characters`,
        filePath,
        line: 2,
        field,
        value,
      }));
    }
  }
  if (typeof frontmatter.legacy_path === 'string') {
    try {
      assertSafeBasename(frontmatter.legacy_path);
    } catch (error) {
      issues.push(new ValidationIssue({
        code: 'UNSAFE_FILENAME',
        severity: 'error',
        message: error.message,
        filePath,
        line: 2,
        field: 'legacy_path',
        value: frontmatter.legacy_path,
      }));
    }
  }
}

function extractRelativeLinks(body, rules) {
  const pattern = new RegExp(rules.links.relativeLinkPattern, 'g');
  const links = [];
  let match;
  while ((match = pattern.exec(body)) !== null) {
    const target = match[1].trim();
    if (target === '') continue;
    if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/|#)/.test(target)) continue;
    const cleaned = target.split(/[\s"']/)[0];
    const line = body.slice(0, match.index).split('\n').length;
    links.push({ target: cleaned, line, column: match.index - body.lastIndexOf('\n', match.index - 1) });
  }
  return links;
}

export function validateRelativeLinks(body, { filePath, baseDir, root = process.cwd(), rules = resolveValidationRules() } = {}) {
  const issues = [];
  if (!rules.links.enabled || !filePath || !rules.links.resolvedPathMustExist) return issues;
  const base = baseDir ?? (isAbsolute(filePath) ? dirname(filePath) : dirname(resolve(root, filePath)));
  for (const link of extractRelativeLinks(body, rules)) {
    const decoded = decodeURIComponent(link.target).replace(/#.*$/, '');
    if (decoded === '') continue;
    if (isAbsolute(decoded) || decoded.includes('..') || decoded.split('/').length > rules.limits.maxRelativeLinkDepth) {
      issues.push(new ValidationIssue({
        code: 'BROKEN_RELATIVE_LINK',
        severity: severityFor(rules, 'BROKEN_RELATIVE_LINK'),
        message: `Unsafe or overly deep relative link: ${link.target}`,
        filePath,
        line: link.line,
        column: link.column,
        field: 'body',
        value: link.target,
      }));
      continue;
    }
    const candidate = resolve(base, decoded);
    const rootPath = resolve(root);
    const rel = relative(rootPath, candidate);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      issues.push(new ValidationIssue({
        code: 'BROKEN_RELATIVE_LINK',
        severity: severityFor(rules, 'BROKEN_RELATIVE_LINK'),
        message: `Relative link escapes root: ${link.target}`,
        filePath,
        line: link.line,
        column: link.column,
        field: 'body',
        value: link.target,
      }));
      continue;
    }
    let exists = false;
    try {
      exists = existsSync(candidate);
      if (exists && !rules.links.followSymlinks) {
        exists = !lstatSync(candidate).isSymbolicLink();
      }
    } catch {
      exists = false;
    }
    if (!exists) {
      issues.push(new ValidationIssue({
        code: 'BROKEN_RELATIVE_LINK',
        severity: severityFor(rules, 'BROKEN_RELATIVE_LINK'),
        message: `Broken relative link: ${link.target}`,
        filePath,
        line: link.line,
        column: link.column,
        field: 'body',
        value: link.target,
      }));
    }
  }
  return issues;
}

/**
 * Validate raw file bytes and content boundaries for a single source document.
 * Never throws for content violations; returns a list of located issues.
 */
export function validateContent({
  buffer,
  content = null,
  filePath = '<unknown>',
  baseDir = null,
  root = process.cwd(),
  rules = resolveValidationRules(),
  currentYear = new Date().getFullYear(),
  checkFrontmatter = null,
  checkLinks = true,
} = {}) {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new PipelineError('validateContent requires a filePath', 'INVALID_INPUT');
  }
  const normalizedRules = rules?.rules ? rules : resolveValidationRules(rules);
  const issues = [];
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.isBuffer(content) ? content : Buffer.from(content ?? '', 'utf8');
  const limits = normalizedRules.limits;

  if (data.length > limits.maxFileBytes) {
    issues.push(new ValidationIssue({
      code: 'FILE_TOO_LARGE',
      severity: severityFor(normalizedRules, 'FILE_TOO_LARGE'),
      message: `File size ${data.length} bytes exceeds limit ${limits.maxFileBytes} bytes`,
      filePath,
      line: 1,
      column: 1,
      field: 'size',
      value: data.length,
    }));
    return issues;
  }

  let text = content;
  if (text === null) {
    try {
      text = decodeUtf8(data, { filePath, code: 'INVALID_UTF8' });
    } catch (error) {
      if (error instanceof ValidationError) return [...error.issues];
      throw error;
    }
  } else if (normalizedRules.encoding.requireUtf8) {
    const reencoded = Buffer.from(text, 'utf8');
    if (!reencoded.equals(data)) {
      issues.push(new ValidationIssue({
        code: 'INVALID_UTF8',
        severity: severityFor(normalizedRules, 'INVALID_UTF8'),
        message: 'Provided content does not match raw UTF-8 bytes',
        filePath,
        line: 1,
        column: 1,
      }));
    }
  }

  if (text.trim().length < limits.minContentChars) {
    issues.push(new ValidationIssue({
      code: 'EMPTY_FILE',
      severity: severityFor(normalizedRules, 'EMPTY_FILE'),
      message: 'File is empty or contains only whitespace',
      filePath,
      line: 1,
      column: 1,
      field: 'content',
    }));
    return issues;
  }

  const controlMatch = CONTROL_CHAR.exec(text);
  if (controlMatch && normalizedRules.encoding.forbidControlChars.includes(controlMatch[0])) {
    const position = positionAt(text, controlMatch.index);
    issues.push(new ValidationIssue({
      code: 'INVALID_CONTROL_CHAR',
      severity: 'error',
      message: `Forbidden control character 0x${controlMatch[0].charCodeAt(0).toString(16).padStart(2, '0')}`,
      filePath,
      line: position.line,
      column: position.column,
    }));
  }

  text.split('\n').forEach((lineText, index) => {
    if (lineText.length > limits.maxLineLength) {
      issues.push(new ValidationIssue({
        code: 'LINE_TOO_LONG',
        severity: 'warning',
        message: `Line ${index + 1} length ${lineText.length} exceeds ${limits.maxLineLength}`,
        filePath,
        line: index + 1,
        column: limits.maxLineLength + 1,
      }));
    }
  });

  const shouldCheckFrontmatter = checkFrontmatter ?? Boolean(text.startsWith(`${normalizedRules.frontmatter.delimiter}\n`) || text.startsWith(`${normalizedRules.frontmatter.delimiter}\r\n`));
  if (shouldCheckFrontmatter && normalizedRules.frontmatter.enabled) {
    const parsed = parseFrontmatter(text, { filePath, rules: normalizedRules });
    issues.push(...parsed.issues);
    validateFrontmatterValues(parsed.frontmatter, { filePath, rules: normalizedRules, issues });
    if (parsed.frontmatter && parsed.frontmatter.published_year !== null
      && Number.isInteger(parsed.frontmatter.published_year)
      && parsed.frontmatter.published_year > currentYear) {
      issues.push(new ValidationIssue({
        code: 'YEAR_FUTURE',
        severity: severityFor(normalizedRules, 'YEAR_FUTURE'),
        message: `published_year ${parsed.frontmatter.published_year} is later than current year ${currentYear}`,
        filePath,
        line: 2,
        field: 'published_year',
        value: parsed.frontmatter.published_year,
      }));
    }
    if (checkLinks) {
      issues.push(...validateRelativeLinks(parsed.body, {
        filePath,
        baseDir,
        root,
        rules: normalizedRules,
      }));
    }
  } else if (checkLinks) {
    issues.push(...validateRelativeLinks(text, {
      filePath,
      baseDir,
      root,
      rules: normalizedRules,
    }));
  }

  issues.sort(compareIssues);
  return issues;
}

/** Validate cross-document uniqueness of ids, slugs and legacy paths. */
export function validateUniqueness(entries, { rules = resolveValidationRules() } = {}) {
  if (!Array.isArray(entries)) {
    throw new PipelineError('validateUniqueness requires an array', 'INVALID_INPUT');
  }
  const normalizedRules = rules?.rules ? rules : resolveValidationRules(rules);
  const seen = { id: new Map(), slug: new Map(), legacyPath: new Map() };
  const issues = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const filePath = entry.filePath ?? entry.relativePath ?? entry.legacyPath ?? '<unknown>';
    const line = entry.line ?? 1;
    for (const [field, code, label] of [
      ['id', 'DUPLICATE_ID', 'ID'],
      ['slug', 'DUPLICATE_SLUG', 'slug'],
      ['legacyPath', 'DUPLICATE_LEGACY_PATH', 'legacy path'],
    ]) {
      const value = entry[field];
      if (value === null || value === undefined || value === '') continue;
      if (seen[field].has(value)) {
        issues.push(new ValidationIssue({
          code,
          severity: severityFor(normalizedRules, code),
          message: `Duplicate ${label} "${value}" (first seen in ${seen[field].get(value)})`,
          filePath,
          line,
          field,
          value,
        }));
      } else {
        seen[field].set(value, filePath);
      }
    }
  }
  return issues.sort(compareIssues);
}

/**
 * Validate content buffers strictly, throwing a ValidationError with all located issues.
 * In non-strict mode use `validateContent` and inspect the returned issues instead.
 */
export function assertValidContent(input) {
  const issues = validateContent(input);
  if (issues.length > 0) {
    throw new ValidationError(issues, { code: 'CONTENT_VALIDATION_FAILED' });
  }
  return true;
}
