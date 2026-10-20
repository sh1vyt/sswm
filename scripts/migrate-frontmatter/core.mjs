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

