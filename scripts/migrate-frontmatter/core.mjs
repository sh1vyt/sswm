import {
  assertSafeFilename,
  InventoryError,
  LEGACY_DIR,
  extractBodyMetadata,
  makeId,
  parseLegacyFilename,
} from '../inventory-legacy/core.mjs';

export const FRONTMATTER_VERSION = 1;
export const DELIMITER = '---';
export const REPORT_PATH = 'reports/frontmatter-migration.json';
export const FIELD_ORDER = [
  'id',
  'title',
  'legacy_title',
  'source',
  'published_year',
  'slug',
  'status',
  'risk_level',
  'legacy_path',
];
export const REQUIRED_FIELDS = [...FIELD_ORDER];
export const STATUSES = ['draft', 'review', 'published', 'archived'];
export const RISK_LEVELS = ['low', 'medium', 'high'];
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ID_PATTERN = /^L-[0-9]{4,}$/;

const HIGH_RISK_SIGNALS = [
  '导师带赚', '包赚', '包赔', '稳赚', '必中', '上岸', '回本',
  '存款', '返利', '赔率', '开户', '注册', '投注', '购彩', '下注', '倍投',
];
const MEDIUM_RISK_SIGNALS = ['快3', '彩票', '计划', '预测', '技巧', '平台', '官网', 'app', '软件'];
const LINK_PATTERN = /https?:\/\/|www\./i;

export class FrontmatterError extends Error {
  constructor(message, code = 'FRONTMATTER_INVALID') {
    super(message);
    this.name = 'FrontmatterError';
    this.code = code;
  }
}

export function classifyRisk(content) {
  if (typeof content !== 'string') {
    throw new FrontmatterError('Risk classification requires string content', 'INVALID_INPUT');
  }
  const signals = [];
  const lower = content.toLowerCase();
  for (const word of HIGH_RISK_SIGNALS) {
    if (lower.includes(word.toLowerCase())) signals.push(`high:${word}`);
  }
  if (LINK_PATTERN.test(content)) signals.push('external-link');
  if (signals.length > 0) return { risk_level: 'high', signals };
  for (const word of MEDIUM_RISK_SIGNALS) {
    if (lower.includes(word.toLowerCase())) signals.push(`medium:${word}`);
  }
  if (signals.length > 0) return { risk_level: 'medium', signals };
  return { risk_level: 'low', signals };
}

export function makeSlug(id, title) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new FrontmatterError(`Invalid id for slug: ${id}`, 'INVALID_ID');
  }
  if (typeof title !== 'string') {
    throw new FrontmatterError('Slug requires a string title', 'INVALID_INPUT');
  }
  const rawTokens = title.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const tokens = rawTokens.filter((token, index) => index !== 0 || !/^(19|20)\d{2}$/.test(token));
  const parts = [id.toLowerCase(), ...tokens.slice(0, 3)];
  const slug = parts.join('-').slice(0, 96).replace(/-+$/, '');
  if (!SLUG_PATTERN.test(slug)) {
    throw new FrontmatterError(`Unable to build slug for ${id}`, 'INVALID_SLUG');
  }
  return slug;
}

function formatScalar(key, value) {
  if (value === null) return 'null';
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new FrontmatterError(`Field ${key} must be an integer or null`, 'INVALID_FIELD_TYPE');
    }
    return String(value);
  }
  if (typeof value !== 'string') {
    throw new FrontmatterError(`Field ${key} must be a string, integer or null`, 'INVALID_FIELD_TYPE');
  }
  if (value.includes('\r') || value.includes('\n')) {
    throw new FrontmatterError(`Field ${key} must be a single-line scalar`, 'INVALID_FIELD_VALUE');
  }
  const needsQuotes = value === '' || /^[\s"']|[\s"':#]|:\s|\s$/.test(value) || value === 'null'
    || value === 'true' || value === 'false';
  if (!needsQuotes) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function unquoteScalar(raw) {
  const text = raw.trim();
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    return text.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) {
    return text.slice(1, -1);
  }
  return text;
}

function decodeScalar(key, raw) {
  const value = unquoteScalar(raw);
  if (value === 'null' && !raw.trim().startsWith('"')) return null;
  if (key === 'published_year') {
    if (value === null) return null;
    if (!/^\d{4}$/.test(value)) {
      throw new FrontmatterError(`Invalid published_year: ${value}`, 'INVALID_FIELD_VALUE');
    }
    return Number(value);
  }
  return value;
}

export function validateFrontmatter(frontmatter) {
  if (!frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter)) {
    throw new FrontmatterError('Frontmatter must be an object', 'INVALID_FRONTMATTER');
  }
  const keys = Object.keys(frontmatter);
  const missing = REQUIRED_FIELDS.filter((field) => !Object.hasOwn(frontmatter, field));
  if (missing.length > 0) {
    throw new FrontmatterError(`Missing required fields: ${missing.join(', ')}`, 'MISSING_FIELDS');
  }
  const extra = keys.filter((key) => !REQUIRED_FIELDS.includes(key));
  if (extra.length > 0) {
    throw new FrontmatterError(`Unexpected fields: ${extra.join(', ')}`, 'UNKNOWN_FIELDS');
  }
  if (!ID_PATTERN.test(frontmatter.id)) {
    throw new FrontmatterError(`Invalid id: ${frontmatter.id}`, 'INVALID_ID');
  }
  for (const field of ['title', 'legacy_title', 'source', 'legacy_path']) {
    const value = frontmatter[field];
    if (typeof value !== 'string' || value.trim() === '') {
      throw new FrontmatterError(`Field ${field} must be a non-empty string`, 'INVALID_FIELD_VALUE');
    }
  }
  if (frontmatter.title.length > 300 || frontmatter.legacy_title.length > 400 || frontmatter.source.length > 120) {
    throw new FrontmatterError('Frontmatter string exceeds schema length limit', 'INVALID_FIELD_VALUE');
  }
  const year = frontmatter.published_year;
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) {
    throw new FrontmatterError(`Invalid published_year: ${year}`, 'INVALID_YEAR');
  }
  if (year === null && frontmatter.status !== 'review') {
    throw new FrontmatterError('Null published_year requires status: review', 'YEAR_REQUIRES_REVIEW');
  }
  if (!SLUG_PATTERN.test(frontmatter.slug) || frontmatter.slug.length > 96) {
    throw new FrontmatterError(`Invalid slug: ${frontmatter.slug}`, 'INVALID_SLUG');
  }
  if (!STATUSES.includes(frontmatter.status)) {
    throw new FrontmatterError(`Invalid status: ${frontmatter.status}`, 'INVALID_STATUS');
  }
  if (!RISK_LEVELS.includes(frontmatter.risk_level)) {
    throw new FrontmatterError(`Invalid risk_level: ${frontmatter.risk_level}`, 'INVALID_RISK_LEVEL');
  }
  assertSafeFilename(frontmatter.legacy_path);
  const parsed = parseLegacyFilename(frontmatter.legacy_path);
  if (frontmatter.title !== parsed.title || frontmatter.source !== parsed.source
      || frontmatter.legacy_title !== frontmatter.legacy_path.slice(0, -3)) {
    throw new FrontmatterError(
      `Filename-derived metadata mismatch for ${frontmatter.legacy_path}`,
      'METADATA_MISMATCH',
    );
  }
  return frontmatter;
}

function checkScalarField(key, value) {
  if (value === null) {
    if (key !== 'published_year') {
      throw new FrontmatterError(`Field ${key} cannot be null`, 'INVALID_FIELD_VALUE');
    }
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new FrontmatterError(`Field ${key} must be an integer or null`, 'INVALID_FIELD_TYPE');
    }
    return;
  }
  if (typeof value !== 'string') {
    throw new FrontmatterError(`Field ${key} must be a string, integer or null`, 'INVALID_FIELD_TYPE');
  }
  if (value.includes('\r') || value.includes('\n')) {
    throw new FrontmatterError(`Field ${key} must be a single-line scalar`, 'INVALID_FIELD_VALUE');
  }
}

export function serializeFrontmatter(frontmatter) {
  validateFrontmatter(frontmatter);
  const lines = [DELIMITER];
  for (const field of FIELD_ORDER) {
    lines.push(`${field}: ${formatScalar(field, frontmatter[field])}`);
  }
  lines.push(DELIMITER);
  // Re-validate parsed scalars so quoting / escaping cannot introduce malformed values.
  const encoded = {};
  for (let index = 1; index < lines.length - 1; index += 1) {
    const [, key, raw] = lines[index].match(/^([a-z_]+):\s*(.*)$/);
    encoded[key] = decodeScalar(key, raw);
    checkScalarField(key, encoded[key]);
  }
  validateFrontmatter(encoded);
  return `${lines.join('\n')}\n`;
}

export function parseFrontmatter(content) {
  if (typeof content !== 'string') {
    throw new FrontmatterError('Frontmatter parsing requires string content', 'INVALID_INPUT');
  }
  const normalized = content.replace(/^\uFEFF/, '');
  const lines = normalized.split('\n');
  if (lines[0] !== DELIMITER) return null;
  const endIndex = lines.findIndex((line, index) => index > 0 && line.trimEnd() === DELIMITER);
  if (endIndex === -1) {
    throw new FrontmatterError('Unclosed frontmatter block', 'UNCLOSED_FRONTMATTER');
  }
  const frontmatter = {};
  for (let index = 1; index < endIndex; index += 1) {
    const line = lines[index];
    if (line.trim() === '') continue;
    const match = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!match) {
      throw new FrontmatterError(`Malformed frontmatter line ${index + 1}: ${line}`, 'MALFORMED_LINE');
    }
    const [, key, raw] = match;
    if (Object.hasOwn(frontmatter, key)) {
      throw new FrontmatterError(`Duplicate frontmatter field: ${key}`, 'DUPLICATE_FIELD');
    }
    frontmatter[key] = decodeScalar(key, raw);
  }
  const remaining = lines.slice(endIndex + 1);
  const body = remaining.join('\n');
  return { frontmatter: validateFrontmatter(frontmatter), body, bodyStart: endIndex + 1 };
}

export function stripFrontmatter(content) {
  const parsed = parseFrontmatter(content);
  return parsed ? parsed.body : content;
}

export function buildIssue(legacyPath, field, code, severity, message, extra = {}) {
  return { legacy_path: legacyPath, field, code, severity, message, ...extra };
}

export function deriveMetadata({ filename, content, sequence, id = makeId(sequence), currentYear = new Date().getFullYear() }) {
  const safe = assertSafeFilename(filename);
  if (typeof content !== 'string') {
    throw new FrontmatterError(`Missing string content for ${safe}`, 'INVALID_INPUT');
  }
  const issues = [];
  const parsed = parseLegacyFilename(safe);
  const body = extractBodyMetadata(content);
  const bodyYear = body.updatedAt ? Number(body.updatedAt.slice(0, 4)) : null;
  let publishedYear = parsed.year;
  let yearSource = 'filename';

  if (publishedYear === null && bodyYear !== null) {
    publishedYear = bodyYear;
    yearSource = 'body';
    issues.push(buildIssue(
      safe, 'published_year', 'YEAR_INFERRED_FROM_BODY', 'warning',
      `Filename lacks a year; inferred ${bodyYear} from body timestamp.`,
      { value: bodyYear },
    ));
  } else if (publishedYear === null) {
    issues.push(buildIssue(
      safe, 'published_year', 'YEAR_MISSING', 'error',
      'No parseable year in filename or body timestamp.',
    ));
  } else if (bodyYear !== null && bodyYear !== publishedYear) {
    issues.push(buildIssue(
      safe, 'published_year', 'YEAR_BODY_MISMATCH', 'warning',
      `Filename year ${publishedYear} differs from body timestamp year ${bodyYear}.`,
      { value: publishedYear, body_year: bodyYear },
    ));
  }
  if (publishedYear !== null && publishedYear > currentYear) {
    issues.push(buildIssue(
      safe, 'published_year', 'YEAR_FUTURE', 'warning',
      `Published year ${publishedYear} is later than current year ${currentYear}.`,
      { value: publishedYear, current_year: currentYear },
    ));
  }

  const { risk_level: riskLevel, signals } = classifyRisk(content);
  if (signals.length > 0) {
    issues.push(buildIssue(
      safe, 'risk_level', 'RISK_SIGNAL', 'info',
      `Classified as ${riskLevel} from ${signals.length} signal(s).`,
      { value: riskLevel, signals: signals.slice(0, 8) },
    ));
  }

  const needsReview = issues.some((issue) => issue.severity !== 'info');
  const frontmatter = validateFrontmatter({
    id,
    title: parsed.title,
    legacy_title: safe.slice(0, -3),
    source: parsed.source,
    published_year: publishedYear,
    slug: makeSlug(id, parsed.title),
    status: needsReview ? 'review' : 'archived',
    risk_level: riskLevel,
    legacy_path: safe,
  });

  return { frontmatter, issues, yearSource, riskSignals: signals };
}

export function buildReport({ generatedAt = new Date().toISOString(), version = FRONTMATTER_VERSION, totalFiles, processed, skipped = [], issues = [] } = {}) {
  if (!Number.isInteger(totalFiles) || totalFiles < 0 || !Number.isInteger(processed) || processed < 0) {
    throw new FrontmatterError('Report counters must be non-negative integers', 'INVALID_REPORT');
  }
  const byCode = {};
  const bySeverity = {};
  for (const issue of issues) {
    byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
    bySeverity[issue.severity] = (bySeverity[issue.severity] ?? 0) + 1;
  }
  return {
    version,
    generatedAt,
    totalFiles,
    processed,
    skipped: [...skipped],
    counts: { byCode, bySeverity },
    issues,
  };
}

export function validateReport(report) {
  if (!report || typeof report !== 'object' || report.version !== FRONTMATTER_VERSION) {
    throw new FrontmatterError('Invalid migration report version', 'INVALID_REPORT');
  }
  if (!Array.isArray(report.issues) || !Array.isArray(report.skipped)) {
    throw new FrontmatterError('Migration report requires issues and skipped arrays', 'INVALID_REPORT');
  }
  if (!report.counts || typeof report.counts !== 'object') {
    throw new FrontmatterError('Migration report requires counts', 'INVALID_REPORT');
  }
  for (const issue of report.issues) {
    if (!issue || typeof issue.legacy_path !== 'string' || typeof issue.code !== 'string'
        || typeof issue.severity !== 'string' || typeof issue.message !== 'string') {
      throw new FrontmatterError('Malformed issue record', 'INVALID_REPORT');
    }
  }
  return report;
}
