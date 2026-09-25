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
