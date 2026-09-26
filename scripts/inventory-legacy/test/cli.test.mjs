import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LEGACY_DIR, MANIFEST_PATH, summarize, validateManifest } from '../core.mjs';
import { listLegacyFiles, listRootMarkdown, migrate, verify } from '../cli.mjs';

const BODY_A = '原文内容A\n更新时间：2026年09月06日15时28分20秒【甲 乙】\n';
const BODY_B = '原文内容B\n更新时间：2026年09月06日15时28分20秒【丙 丁】\n';

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'sswm-inventory-'));
  writeFileSync(join(root, '2026第一科普：快3技巧--优选财经.md'), BODY_A, 'utf8');
  writeFileSync(join(root, '2025重点归纳：快3打法--众诚财经.md'), BODY_B, 'utf8');
  return root;
}

test('migrate dry-run leaves root untouched but builds manifest', () => {
  const root = sandbox();
  try {
    const result = migrate({ root, dryRun: true });
    assert.equal(result.dryRun, true);
    assert.equal(result.moved, 2);
    assert.equal(result.summary.count, 2);
    assert.deepEqual(listRootMarkdown(root), [
      '2025重点归纳：快3打法--众诚财经.md',
      '2026第一科普：快3技巧--优选财经.md',
    ]);
    assert.equal(listLegacyFiles(root).length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('migrate moves files byte-for-byte and writes verifiable manifest', () => {
  const root = sandbox();
  try {
    const result = migrate({ root });
    assert.equal(result.summary.count, 2);
    assert.equal(listRootMarkdown(root).length, 0);
    assert.equal(listLegacyFiles(root).length, 2);

    const manifest = validateManifest(JSON.parse(readFileSync(join(root, MANIFEST_PATH), 'utf8')));
    assert.equal(summarize(manifest).byYear['2025'], 1);
    for (const entry of manifest.entries) {
      assert.equal(readFileSync(join(root, ...entry.path.split('/')), 'utf8'),
        entry.originalPath.startsWith('2025') ? BODY_B : BODY_A);
    }
    assert.deepEqual(verify({ root }), {
      ok: true,
      checked: 2,
      errors: [],
      summary: summarize(manifest),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verify detects mutated legacy content and unmigrated root files', () => {
  const root = sandbox();
  try {
    migrate({ root });
    const first = readFileSync(join(root, LEGACY_DIR, '2026第一科普：快3技巧--优选财经.md'), 'utf8');
    writeFileSync(join(root, LEGACY_DIR, '2026第一科普：快3技巧--优选财经.md'), `${first}变更`, 'utf8');
    writeFileSync(join(root, '2027新文章--测试财经.md'), '新文件', 'utf8');

    const result = verify({ root });
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('Checksum mismatch')));
    assert.ok(result.errors.some((e) => e.includes('Unmigrated legacy Markdown')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verify reports missing manifest and migrate rejects empty corpus', () => {
  const root = mkdtempSync(join(tmpdir(), 'sswm-inventory-empty-'));
  try {
    assert.throws(() => verify({ root }), { code: 'MANIFEST_READ_ERROR' });
    assert.throws(() => migrate({ root }), { code: 'NO_SOURCE_FILES' });
    mkdirSync(join(root, LEGACY_DIR), { recursive: true });
    assert.deepEqual(listLegacyFiles(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
