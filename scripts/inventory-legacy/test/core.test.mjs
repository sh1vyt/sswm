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
