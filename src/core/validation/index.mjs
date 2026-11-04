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

