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
