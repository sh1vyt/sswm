import { createHash } from 'node:crypto';
import { PipelineError, assertObject, assertSafeBasename, compareStrings } from '../types.mjs';
import { ValidationError, ValidationIssue } from '../errors/index.mjs';
import { decodeUtf8, positionAt, resolveValidationRules, severityFor } from '../validation/index.mjs';

export const DEFAULT_PARSER_OPTIONS = {
  headingPattern: '<h1[^>]*>([^<]+)<\\/h1>',
  fallbackHeadingPattern: '^#\\s+(.+)$',
  timestampPattern: '更新时间：(\\d{4})年(\\d{2})月(\\d{2})日(\\d{2})时(\\d{2})分(\\d{2})秒',
  linkPattern: 'https?:\\/\\/|www\\.',
};

export function resolveParserOptions(options = {}) {
  assertObject(options, 'Parser options');
  return {
    headingPattern: options.headingPattern ?? DEFAULT_PARSER_OPTIONS.headingPattern,
    fallbackHeadingPattern: options.fallbackHeadingPattern ?? DEFAULT_PARSER_OPTIONS.fallbackHeadingPattern,
    timestampPattern: options.timestampPattern ?? DEFAULT_PARSER_OPTIONS.timestampPattern,
    linkPattern: options.linkPattern ?? DEFAULT_PARSER_OPTIONS.linkPattern,
  };
}

/**
 * Parse the legacy `<title>--<source>.md` filename contract.
 * Leading 19xx/20xx year prefixes are separated from the title.
 */
export function parseLegacyFilename(filename) {
  assertSafeBasename(filename);
  const stem = filename.slice(0, -3);
  const parts = stem.split('--');
  if (parts.length !== 2 || parts[0].trim() === '' || parts[1].trim() === '') {
    throw new PipelineError(
      `Legacy filename must follow "<title>--<source>.md": ${filename}`,
      'INVALID_FILENAME_FORMAT',
    );
  }
  const [rawTitle, rawSource] = parts;
  const yearMatch = rawTitle.match(/^((?:19|20)\d{2})(?:[\s：:｜|_·-]+)?/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  const title = (yearMatch ? rawTitle.slice(yearMatch[0].length) : rawTitle).trim();
  const source = rawSource.trim();
  if (title === '') {
    throw new PipelineError(`Legacy filename has an empty title: ${filename}`, 'EMPTY_TITLE');
  }
  return {
    legacyPath: filename,
    legacyTitle: stem,
    title,
    source,
    year,
  };
}

export function extractHeading(content, options = {}) {
  if (typeof content !== 'string') {
    throw new PipelineError('Markdown parsing requires string content', 'INVALID_INPUT');
  }
  const opts = resolveParserOptions(options);
  const htmlMatch = content.match(new RegExp(opts.headingPattern, 'i'));
  if (htmlMatch) return htmlMatch[1].trim() || null;
  const mdMatch = content.match(new RegExp(opts.fallbackHeadingPattern, 'm'));
  return mdMatch ? mdMatch[1].trim() || null : null;
}

export function extractUpdatedAt(content, options = {}) {
  if (typeof content !== 'string') {
    throw new PipelineError('Markdown parsing requires string content', 'INVALID_INPUT');
  }
  const opts = resolveParserOptions(options);
  const match = content.match(new RegExp(opts.timestampPattern));
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
  const parsed = new Date(`${iso}+08:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return iso;
}

export function extractLinks(content, options = {}) {
  if (typeof content !== 'string') {
    throw new PipelineError('Markdown parsing requires string content', 'INVALID_INPUT');
  }
  const opts = resolveParserOptions(options);
  const pattern = new RegExp(opts.linkPattern, 'i');
  const matches = content.match(new RegExp(opts.linkPattern, 'gi')) ?? [];
  return { hasExternalLink: pattern.test(content), linkCount: matches.length };
}

export function parseMarkdown({ filename, relativePath = filename, content, options = {} } = {}) {
  assertSafeBasename(filename);
  if (typeof content !== 'string') {
    throw new PipelineError(`Missing string content for ${filename}`, 'INVALID_INPUT');
  }
  const opts = resolveParserOptions(options);
  const name = parseLegacyFilename(filename);
  const buffer = Buffer.from(content, 'utf8');
  const heading = extractHeading(content, opts);
  const updatedAt = extractUpdatedAt(content, opts);
  const links = extractLinks(content, opts);
  return {
    ...name,
    relativePath,
    heading,
    updatedAt,
    hasExternalLink: links.hasExternalLink,
    linkCount: links.linkCount,
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
  };
}

export function parseSourceBatch(records, { options = {}, strict = false } = {}) {
  if (!Array.isArray(records)) {
    throw new PipelineError('parseSourceBatch requires an array of records', 'INVALID_INPUT');
  }
  const parsed = [];
  const errors = [];
  const sorted = [...records].sort((a, b) => compareStrings(a.filename, b.filename));
  for (const record of sorted) {
    try {
      parsed.push(parseMarkdown(record));
    } catch (error) {
      if (strict) throw error;
      errors.push({ filename: record?.filename ?? '<unknown>', code: error.code ?? 'PARSE_ERROR', message: error.message });
    }
  }
  return { documents: parsed, errors };
}
