import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LEGACY_DIR, MANIFEST_PATH, buildManifest, summarize } from '../../inventory-legacy/core.mjs';
import { REPORT_PATH, parseFrontmatter, validateReport } from '../core.mjs';
import { listLegacyMarkdown, listRootMarkdown, migrate, verify } from '../cli.mjs';

const BODY_A = '快3导师带赚，两期必中。\n更新时间：2026年09月06日15时28分20秒【深耕厚植】\n';
const BODY_B = '普通财经观察。\n更新时间：2026年09月06日15时28分20秒【甲乙丙丁】\n';
const NAME_A = '2026第一科普：快3技巧--优选财经.md';
const NAME_B = '2026财经观察--测试财经.md';

function sandbox({ withManifest = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sswm-frontmatter-'));
  writeFileSync(join(root, NAME_A), BODY_A, 'utf8');
  writeFileSync(join(root, NAME_B), BODY_B, 'utf8');
  if (withManifest) {
    const manifest = buildManifest([
      { filename: NAME_A, content: BODY_A },
      { filename: NAME_B, content: BODY_B },
    ]);
    mkdirSync(join(root, 'content'), { recursive: true });
    writeFileSync(join(root, MANIFEST_PATH), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    return { root, manifest };
  }
  return { root, manifest: null };
}

test('migrate dry-run writes nothing but produces full report and entries', () => {
  const { root } = sandbox();
  try {
    const result = migrate({ root, dryRun: true, currentYear: 2026 });
    assert.equal(result.dryRun, true);
    assert.equal(result.totalFiles, 2);
    assert.equal(result.processed, 2);
    assert.equal(listRootMarkdown(root).length, 2);
    assert.equal(listLegacyMarkdown(root).length, 0);
    assert.throws(() => readFileSync(join(root, REPORT_PATH)), { code: 'ENOENT' });
    assert.deepEqual(result.entries.map((e) => e.frontmatter.id), ['L-0001', 'L-0002']);
    assert.ok(result.report.counts.byCode.RISK_SIGNAL >= 1);
    validateReport(result.report);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
