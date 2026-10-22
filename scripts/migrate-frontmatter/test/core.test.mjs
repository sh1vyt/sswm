import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  FrontmatterError,
  FIELD_ORDER,
  REQUIRED_FIELDS,
  buildIssue,
  buildReport,
  classifyRisk,
  deriveMetadata,
  makeSlug,
  parseFrontmatter,
  serializeFrontmatter,
  stripFrontmatter,
  validateFrontmatter,
  validateReport,
} from '../core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA = JSON.parse(readFileSync(resolve(__dirname, '../../../content/_schema/frontmatter.schema.json'), 'utf8'));

const BODY = '快3导师带赚，两期必中。\n更新时间：2026年09月06日15时28分20秒【深耕厚植】\n';
const FILENAME = '2026第一科普：快3技巧--优选财经.md';

function validFrontmatter(overrides = {}) {
  return {
    id: 'L-0001',
    title: '第一科普：快3技巧',
    legacy_title: '2026第一科普：快3技巧',
    source: '优选财经',
    published_year: 2026,
    slug: 'l-0001',
    status: 'archived',
    risk_level: 'high',
    legacy_path: FILENAME,
    ...overrides,
  };
}

test('schema declares all required fields and consistent enums', () => {
  assert.deepEqual(SCHEMA.required, REQUIRED_FIELDS);
  assert.deepEqual(Object.keys(SCHEMA.properties), FIELD_ORDER);
  assert.equal(SCHEMA.additionalProperties, false);
  assert.deepEqual(SCHEMA.properties.status.enum, ['draft', 'review', 'published', 'archived']);
  assert.deepEqual(SCHEMA.properties.risk_level.enum, ['low', 'medium', 'high']);
});

test('classifyRisk distinguishes high, medium and low signals', () => {
  assert.equal(classifyRisk('导师带赚，稳赚不赔 http://example.com').risk_level, 'high');
  assert.ok(classifyRisk('导师带赚').signals.includes('high:导师带赚'));
  assert.equal(classifyRisk('快3计划技巧').risk_level, 'medium');
  assert.deepEqual(classifyRisk('普通财经观察'), { risk_level: 'low', signals: [] });
  assert.throws(() => classifyRisk(null), { code: 'INVALID_INPUT' });
});

test('makeSlug enforces id pattern and produces deterministic ASCII slug', () => {
  assert.equal(makeSlug('L-0001', '2026第一科普：Quick 3 Tips'), 'l-0001-quick-3-tips');
  assert.equal(makeSlug('L-0001', '中文标题'), 'l-0001');
  assert.throws(() => makeSlug('bad', '标题'), { code: 'INVALID_ID' });
  assert.throws(() => makeSlug('L-0001', null), { code: 'INVALID_INPUT' });
});

test('validateFrontmatter checks required fields, types and filename consistency', () => {
  assert.deepEqual(validateFrontmatter(validFrontmatter()), validFrontmatter());
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), title: undefined }), { code: 'MISSING_FIELDS' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), extra: 1 }), { code: 'UNKNOWN_FIELDS' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), id: 'X-1' }), { code: 'INVALID_ID' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), published_year: 1850 }), { code: 'INVALID_YEAR' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), published_year: null }), { code: 'YEAR_REQUIRES_REVIEW' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), published_year: 2026.5 }), { code: 'INVALID_YEAR' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), slug: 'Bad_Slug' }), { code: 'INVALID_SLUG' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), status: 'live' }), { code: 'INVALID_STATUS' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), risk_level: 'extreme' }), { code: 'INVALID_RISK_LEVEL' });
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), legacy_path: '../x--y.md' }), InventoryError);
  assert.throws(() => validateFrontmatter({ ...validFrontmatter(), title: '篡改标题' }), { code: 'METADATA_MISMATCH' });
  assert.doesNotThrow(() => validateFrontmatter({
    ...validFrontmatter(), published_year: null, status: 'review',
  }));
});

test('serializeFrontmatter and parseFrontmatter round-trip scalars and body verbatim', () => {
  const fm = validFrontmatter({ title: '第一科普：快3技巧: 说明' });
  const serialized = serializeFrontmatter(fm);
  assert.ok(serialized.startsWith('---\nid: L-0001\n'));
  const parsed = parseFrontmatter(`${serialized}${BODY}`);
  assert.deepEqual(parsed.frontmatter, fm);
  assert.equal(parsed.body, BODY);
  assert.equal(stripFrontmatter(`${serialized}${BODY}`), BODY);
});

test('parseFrontmatter returns null for plain body or rejects malformed blocks', () => {
  assert.equal(parseFrontmatter('正文'), null);
  assert.equal(stripFrontmatter('正文'), '正文');
  assert.throws(() => parseFrontmatter('---\nid: L-0001\n正文'), { code: 'UNCLOSED_FRONTMATTER' });
  assert.throws(() => parseFrontmatter('---\nnot a field\n---\n正文'), { code: 'MALFORMED_LINE' });
  assert.throws(() => parseFrontmatter('---\nid: L-0001\nid: L-0002\n---\n正文'), { code: 'DUPLICATE_FIELD' });
  assert.throws(() => parseFrontmatter('---\n---\n正文'), { code: 'MISSING_FIELDS' });
  assert.throws(() => parseFrontmatter(null), { code: 'INVALID_INPUT' });
  assert.throws(() => serializeFrontmatter({ ...validFrontmatter(), title: '多行\n标题' }), { code: 'INVALID_FIELD_VALUE' });
});

test('deriveMetadata extracts year from filename and records body mismatch', () => {
  const result = deriveMetadata({ filename: FILENAME, content: BODY, sequence: 1, currentYear: 2026 });
  assert.equal(result.frontmatter.published_year, 2026);
  assert.equal(result.frontmatter.status, 'review');
  assert.equal(result.frontmatter.id, 'L-0001');
  assert.equal(result.yearSource, 'filename');
  assert.ok(result.issues.some((issue) => issue.code === 'RISK_SIGNAL'));
  assert.ok(result.issues.some((issue) => issue.code === 'YEAR_BODY_MISMATCH'));
});
