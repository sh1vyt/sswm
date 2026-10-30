import { PipelineError, assertNonEmptyString, assertNonNegativeInteger, assertObject, assertStringArray, compareStrings } from '../types.mjs';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ID_PATTERN = /^C-[0-9]{4,}$/;
export const VALID_STATUSES = ['draft', 'review', 'published', 'archived'];
export const VALID_RISK_LEVELS = ['low', 'medium', 'high'];

export const DEFAULT_NORMALIZER_OPTIONS = {
  idPrefix: 'C-',
  idWidth: 4,
  slugMaxLength: 96,
  slugTokenLimit: 3,
  timezone: '+08:00',
  status: 'review',
  defaultRiskLevel: 'low',
  highRiskSignals: [
    '导师带赚', '包赚', '包赔', '稳赚', '必中', '上岸', '回本',
    '存款', '返利', '赔率', '开户', '注册', '投注', '购彩', '下注', '倍投',
  ],
  mediumRiskSignals: ['快3', '彩票', '计划', '预测', '技巧', '平台', '官网', 'app', '软件'],
};

export function resolveNormalizerOptions(options = {}) {
  assertObject(options, 'Normalizer options');
  const merged = { ...DEFAULT_NORMALIZER_OPTIONS, ...options };
  assertNonEmptyString(merged.idPrefix, 'idPrefix');
  assertNonNegativeInteger(merged.idWidth, 'idWidth');
  assertNonNegativeInteger(merged.slugMaxLength, 'slugMaxLength');
  assertNonNegativeInteger(merged.slugTokenLimit, 'slugTokenLimit');
  if (merged.idWidth < 4 || merged.slugMaxLength < 8 || merged.slugTokenLimit > 6) {
    throw new PipelineError('Normalizer numeric bounds are invalid', 'INVALID_OPTIONS');
  }
  assertStringArray(merged.highRiskSignals, 'highRiskSignals');
  assertStringArray(merged.mediumRiskSignals, 'mediumRiskSignals');
  if (!VALID_STATUSES.includes(merged.status)) {
    throw new PipelineError(`Invalid default status: ${merged.status}`, 'INVALID_STATUS');
  }
  if (!VALID_RISK_LEVELS.includes(merged.defaultRiskLevel)) {
    throw new PipelineError(`Invalid default risk level: ${merged.defaultRiskLevel}`, 'INVALID_RISK_LEVEL');
  }
  return merged;
}

export function normalizeTitle(title) {
  const normalized = assertNonEmptyString(title, 'Title', 'EMPTY_TITLE').replace(/\s+/g, ' ').trim();
  if (normalized.length > 300) {
    throw new PipelineError('Title exceeds 300 characters', 'TITLE_TOO_LONG');
  }
  return normalized;
}

export function normalizeSource(source) {
  const normalized = assertNonEmptyString(source, 'Source', 'EMPTY_SOURCE').replace(/\s+/g, ' ').trim();
  if (normalized.length > 120) {
    throw new PipelineError('Source exceeds 120 characters', 'SOURCE_TOO_LONG');
  }
  return normalized;
}

export function makeId(sequence, options = {}) {
  const opts = resolveNormalizerOptions(options);
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new PipelineError('Sequence must be a positive integer', 'INVALID_SEQUENCE');
  }
  return `${opts.idPrefix}${String(sequence).padStart(opts.idWidth, '0')}`;
}

export function makeSlug(id, title, options = {}) {
  const opts = resolveNormalizerOptions(options);
  assertNonEmptyString(id, 'id', 'INVALID_ID');
  const rawTokens = (title ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const tokens = rawTokens.filter((token, index) => index !== 0 || !/^(19|20)\d{2}$/.test(token));
  const parts = [id.toLowerCase(), ...tokens.slice(0, opts.slugTokenLimit)];
  const slug = parts.join('-').slice(0, opts.slugMaxLength).replace(/-+$/, '');
  if (!SLUG_PATTERN.test(slug)) {
    throw new PipelineError(`Unable to build slug for ${id}`, 'INVALID_SLUG');
  }
  return slug;
}

export function normalizeYear(year, updatedAt, currentYear = new Date().getFullYear()) {
  let resolved = year ?? null;
  let source = year === null ? null : 'filename';
  const issues = [];
  if (resolved !== null && (!Number.isInteger(resolved) || resolved < 1900 || resolved > 2100)) {
    throw new PipelineError(`Invalid published year: ${resolved}`, 'INVALID_YEAR');
  }
  if (resolved === null && updatedAt) {
    resolved = Number(updatedAt.slice(0, 4));
    source = 'body';
    issues.push({ field: 'published_year', code: 'YEAR_INFERRED_FROM_BODY', severity: 'warning' });
  }
  if (resolved === null) {
    issues.push({ field: 'published_year', code: 'YEAR_MISSING', severity: 'error' });
  }
  if (resolved !== null && Number.isInteger(currentYear) && resolved > currentYear) {
    issues.push({ field: 'published_year', code: 'YEAR_FUTURE', severity: 'warning' });
  }
  return { year: resolved, yearSource: source, issues };
}

export function classifyRisk(content, options = {}) {
  if (typeof content !== 'string') {
    throw new PipelineError('Risk classification requires string content', 'INVALID_INPUT');
  }
  const opts = resolveNormalizerOptions(options);
  const lower = content.toLowerCase();
  const signals = [];
  for (const word of opts.highRiskSignals) {
    if (lower.includes(word.toLowerCase())) signals.push(`high:${word}`);
  }
  if (signals.length > 0) return { riskLevel: 'high', signals };
  for (const word of opts.mediumRiskSignals) {
    if (lower.includes(word.toLowerCase())) signals.push(`medium:${word}`);
  }
  if (signals.length > 0) return { riskLevel: 'medium', signals };
  return { riskLevel: opts.defaultRiskLevel, signals: [] };
}

export function normalizeDocument(document, { sequence = 1, options = {}, content = '', currentYear = new Date().getFullYear() } = {}) {
  assertObject(document, 'Document', 'INVALID_DOCUMENT');
  const opts = resolveNormalizerOptions(options);
  const title = normalizeTitle(document.title);
  const source = normalizeSource(document.source);
  const id = makeId(sequence, opts);
  const slug = makeSlug(id, title, opts);
  const yearInfo = normalizeYear(document.year, document.updatedAt, currentYear);
  const risk = classifyRisk(content || '', opts);
  const issues = [...yearInfo.issues];
  if (risk.signals.length > 0) {
    issues.push({ field: 'risk_level', code: 'RISK_SIGNAL', severity: 'info' });
  }
  const needsReview = issues.some((issue) => issue.severity !== 'info');
  return {
    id,
    sequence,
    slug,
    title,
    source,
    publishedYear: yearInfo.year,
    yearSource: yearInfo.yearSource,
    heading: document.heading ?? null,
    updatedAt: document.updatedAt ?? null,
    status: needsReview ? 'review' : opts.status,
    riskLevel: risk.riskLevel,
    riskSignals: risk.signals,
    hasExternalLink: Boolean(document.hasExternalLink),
    legacyPath: document.legacyPath ?? document.filename,
    bytes: document.bytes ?? 0,
    sha256: document.sha256 ?? null,
    issues,
  };
}

export function normalizeBatch(documents, { options = {}, currentYear = new Date().getFullYear(), contentByPath = new Map() } = {}) {
  if (!Array.isArray(documents)) {
    throw new PipelineError('normalizeBatch requires an array of documents', 'INVALID_INPUT');
  }
  const sorted = [...documents].sort((a, b) => compareStrings(a.legacyPath ?? a.filename ?? '', b.legacyPath ?? b.filename ?? ''));
  const seenSlugs = new Set();
  const entries = [];
  sorted.forEach((document, index) => {
    const entry = normalizeDocument(document, {
      sequence: index + 1,
      options,
      content: contentByPath.get(document.relativePath ?? document.legacyPath) ?? '',
      currentYear,
    });
    if (seenSlugs.has(entry.slug)) {
      throw new PipelineError(`Duplicate slug generated: ${entry.slug}`, 'DUPLICATE_SLUG');
    }
    seenSlugs.add(entry.slug);
    entries.push(entry);
  });
  return entries;
}
