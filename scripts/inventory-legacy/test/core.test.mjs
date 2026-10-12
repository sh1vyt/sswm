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

test('makeId enforces positive integer sequence', () => {
  assert.equal(makeId(1), 'L-0001');
  assert.equal(makeId(12345), 'L-12345');
  assert.throws(() => makeId(0), { code: 'INVALID_SEQUENCE' });
  assert.throws(() => makeId(1.5), { code: 'INVALID_SEQUENCE' });
});

test('buildEntry preserves original content hash and derived metadata', () => {
  const entry = buildEntry({ filename: fixture().filename, content: SAMPLE, sequence: 7 });
  assert.equal(entry.id, 'L-0007');
  assert.equal(entry.sequence, 7);
  assert.equal(entry.path, `${LEGACY_DIR}/2026第一科普：快3技巧--优选财经.md`);
  assert.equal(entry.title, '第一科普：快3技巧');
  assert.equal(entry.year, 2026);
  assert.equal(entry.source, '优选财经');
  assert.equal(entry.sha256, sha256(SAMPLE));
  assert.equal(entry.bytes, Buffer.byteLength(SAMPLE, 'utf8'));
  assert.equal(entry.updatedAt, '2026-09-06T15:28:20+08:00');
});

test('buildManifest sorts entries deterministically and validates', () => {
  const second = fixture({ filename: '2026案例巡览｜彩票快3下载--浠水财经.md', content: '另一篇正文' });
  const first = fixture();
  const manifest = buildManifest([second, first], { generatedAt: '2026-10-21T00:00:00.000Z' });
  assert.equal(manifest.version, MANIFEST_VERSION);
  assert.equal(manifest.count, 2);
  assert.deepEqual(manifest.entries.map((e) => e.originalPath), [second.filename, first.filename]);
  assert.deepEqual(manifest.entries.map((e) => e.id), ['L-0001', 'L-0002']);
  assert.doesNotThrow(() => validateManifest(manifest));
});

test('buildManifest rejects duplicates, missing content and unsupported algorithm', () => {
  assert.throws(() => buildManifest([fixture(), fixture()]), { code: 'DUPLICATE_FILENAME' });
  assert.throws(() => buildManifest([fixture({ content: undefined })]), { code: 'INVALID_INPUT' });
  assert.throws(() => buildManifest([fixture()], { algorithm: 'md5' }), { code: 'UNSUPPORTED_ALGORITHM' });
  assert.throws(() => buildManifest('not-array'), { code: 'INVALID_INPUT' });
});

test('validateManifest catches corrupted checksums, paths and numbering', () => {
  const base = buildManifest([fixture()]);
  const tampered = structuredClone(base);
  tampered.entries[0].sha256 = '0'.repeat(64);
  assert.throws(() => validateManifest(tampered), { code: 'INVALID_CHECKSUM' });

  const checksumMismatch = structuredClone(base);
  checksumMismatch.entries[0].sha256 = '0'.repeat(64);
  assert.equal(verifyManifest(checksumMismatch, () => Buffer.from(SAMPLE)).ok, false);

  const countMismatch = structuredClone(base);
  countMismatch.count = 99;
  assert.throws(() => validateManifest(countMismatch), { code: 'COUNT_MISMATCH' });

  const badPath = structuredClone(base);
  badPath.entries[0].path = 'elsewhere/file.md';
  assert.throws(() => validateManifest(badPath), { code: 'INVALID_PATH' });

  const badNumbering = structuredClone(base);
  badNumbering.entries[0].sequence = 3;
  assert.throws(() => validateManifest(badNumbering), { code: 'INVALID_NUMBERING' });

  const badMetadata = structuredClone(base);
  badMetadata.entries[0].source = '伪造来源';
  assert.throws(() => validateManifest(badMetadata), { code: 'METADATA_MISMATCH' });
});

test('verifyManifest checks file contents, extra files and missing files', () => {
  const manifest = buildManifest([fixture()]);
  const path = manifest.entries[0].path;
  const files = new Map([[path, Buffer.from(SAMPLE, 'utf8')]]);
  const readFile = (p) => {
    if (!files.has(p)) throw new Error('ENOENT');
    return files.get(p);
  };
  assert.deepEqual(verifyManifest(manifest, readFile, [path]), { ok: true, checked: 1, errors: [] });

  files.set(path, Buffer.from(`${SAMPLE}篡改`, 'utf8'));
  const altered = verifyManifest(manifest, readFile, [path]);
  assert.equal(altered.ok, false);
  assert.ok(altered.errors.some((e) => e.includes('Checksum mismatch')));

  files.set(path, Buffer.from(SAMPLE, 'utf8'));
  const extra = verifyManifest(manifest, readFile, [path, `${LEGACY_DIR}/unexpected.md`]);
  assert.equal(extra.ok, false);
  assert.ok(extra.errors.some((e) => e.includes('Unexpected file')));

  const missing = verifyManifest(manifest, readFile, []);
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes('Missing file')));

  const unreadable = verifyManifest(buildManifest([fixture()]), () => { throw new Error('EACCES'); });
  assert.equal(unreadable.ok, false);
  assert.ok(unreadable.errors.some((e) => e.includes('Cannot read')));
});

test('summarize aggregates year/source counts and body metadata stats', () => {
  const manifest = buildManifest([
    fixture(),
    fixture({ filename: '2025重点归纳：快3打法--众诚财经.md', content: '无更新时间的正文' }),
    fixture({ filename: '1分钟解读：怎么玩--法务财经.md', content: SAMPLE }),
  ]);
  const stats = summarize(manifest);
  assert.equal(stats.count, 3);
  assert.equal(stats.missingYear, 1);
  assert.equal(stats.updatedAtCount, 2);
  assert.equal(stats.distinctSources, 3);
  assert.equal(stats.byYear['2026'], 1);
  assert.equal(stats.byYear['2025'], 1);
  assert.equal(stats.byYear.unknown, 1);
  assert.equal(stats.totalBytes, manifest.entries.reduce((sum, e) => sum + e.bytes, 0));
});
