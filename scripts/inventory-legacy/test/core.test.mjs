import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  InventoryError,
  LEGACY_DIR,
  MANIFEST_VERSION,
  assertSafeFilename,
  buildEntry,
  buildManifest,
  extractBodyMetadata,
  makeId,
  parseLegacyFilename,
  sha256,
  summarize,
  validateManifest,
  verifyManifest,
} from '../core.mjs';

const SAMPLE = [
  '快3聊天室计划怎么玩 ✅ 信誉平台：HF336.CC',
  '',
  '<strong><h1>导师带赚，两期必中: WWW.95HF.VIP 点击注册即可</h1></strong>',
  '',
  '更新时间：2026年09月06日15时28分20秒【深耕厚植 ASDFGHJ 興邦強基】',
].join('\n');

function fixture(overrides = {}) {
  return {
    filename: '2026第一科普：快3技巧--优选财经.md',
    content: SAMPLE,
    ...overrides,
  };
}

test('sha256 produces known digest and rejects bad input', () => {
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256(Buffer.from('abc', 'utf8')), sha256('abc'));
  assert.throws(() => sha256(42), { code: 'INVALID_INPUT' });
});

test('assertSafeFilename rejects path traversal and non-markdown', () => {
  assert.equal(assertSafeFilename('2026标题--来源.md'), '2026标题--来源.md');
  for (const bad of ['../x.md', 'a/b.md', 'a\\b.md', '..', 'notes.txt', '', 'a.md\u0000']) {
    assert.throws(() => assertSafeFilename(bad), InventoryError);
  }
});

test('parseLegacyFilename extracts title, year and source', () => {
  assert.deepEqual(parseLegacyFilename('2026 抖音调整公告快3回本--标准财经.md'), {
    title: '抖音调整公告快3回本',
    year: 2026,
    source: '标准财经',
  });
  assert.deepEqual(parseLegacyFilename('2025重点归纳：快3打法--众诚财经.md'), {
    title: '重点归纳：快3打法',
    year: 2025,
    source: '众诚财经',
  });
  assert.deepEqual(parseLegacyFilename('1分钟解读：怎么玩--法务财经.md'), {
    title: '1分钟解读：怎么玩',
    year: null,
    source: '法务财经',
  });
});

test('parseLegacyFilename reports malformed names', () => {
  assert.throws(() => parseLegacyFilename('no-separator.md'), { code: 'INVALID_FILENAME_FORMAT' });
  assert.throws(() => parseLegacyFilename('标题--.md'), { code: 'INVALID_FILENAME_FORMAT' });
  assert.throws(() => parseLegacyFilename('2026--来源.md'), { code: 'EMPTY_TITLE' });
  assert.throws(() => parseLegacyFilename('../escape--x.md'), { code: 'UNSAFE_FILENAME' });
});

test('extractBodyMetadata reads heading and timestamp with boundary handling', () => {
  assert.deepEqual(extractBodyMetadata(SAMPLE), {
    heading: '导师带赚，两期必中: WWW.95HF.VIP 点击注册即可',
    updatedAt: '2026-09-06T15:28:20+08:00',
  });
  assert.deepEqual(extractBodyMetadata('# Markdown Title\n正文'), {
    heading: 'Markdown Title',
    updatedAt: null,
  });
  assert.deepEqual(extractBodyMetadata('无标题正文'), { heading: null, updatedAt: null });
  assert.throws(() => extractBodyMetadata(null), { code: 'INVALID_INPUT' });
});
