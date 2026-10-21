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

test('migrate writes frontmatter preserving body and manifest IDs, and verifies cleanly', () => {
  const { root, manifest } = sandbox();
  try {
    const result = migrate({ root, currentYear: 2026 });
    assert.equal(result.processed, 2);
    assert.equal(listRootMarkdown(root).length, 2);
    assert.equal(listLegacyMarkdown(root).length, 2);

    const manifestIds = new Map(manifest.entries.map((e) => [e.originalPath, e.id]));
    for (const entry of result.entries) {
      const raw = readFileSync(join(root, ...entry.path.split('/')), 'utf8');
      const parsed = parseFrontmatter(raw);
      assert.equal(parsed.frontmatter.id, manifestIds.get(entry.frontmatter.legacy_path));
      assert.equal(parsed.body, entry.frontmatter.legacy_path === NAME_A ? BODY_A : BODY_B);
      assert.equal(parsed.frontmatter.status, entry.frontmatter.legacy_path === NAME_A ? 'review' : 'archived');
    }
    const report = validateReport(JSON.parse(readFileSync(join(root, REPORT_PATH), 'utf8')));
    assert.equal(report.processed, 2);
    assert.deepEqual(verify({ root }), {
      ok: true,
      checked: 2,
      statuses: { archived: 1, review: 1, published: 0, draft: 0 },
      riskLevels: { low: 1, medium: 0, high: 1 },
      errors: [],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('migrate reports unparseable filenames and missing years in review report', () => {
  const { root } = sandbox();
  try {
    writeFileSync(join(root, 'malformed-name.md'), '无年份正文', 'utf8');
    writeFileSync(join(root, '1分钟解读：怎么玩--法务财经.md'), '无年份正文', 'utf8');
    const result = migrate({ root, currentYear: 2026 });
    assert.equal(result.skipped, 1);
    assert.equal(result.report.counts.byCode.INVALID_FILENAME_FORMAT, 1);
    assert.equal(result.report.counts.byCode.YEAR_MISSING, 1);
    assert.ok(result.report.issues.some((issue) => issue.code === 'YEAR_MISSING'
      && issue.legacy_path === '1分钟解读：怎么玩--法务财经.md'));
    assert.equal(verify({ root }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('migrate does not overwrite invalid existing frontmatter and reports it', () => {
  const { root } = sandbox();
  try {
    mkdirSync(join(root, LEGACY_DIR), { recursive: true });
    const target = join(root, LEGACY_DIR, NAME_B);
    writeFileSync(target, '---\nid: L-0002\n---\n已存在正文', 'utf8');
    const result = migrate({ root, currentYear: 2026 });
    assert.equal(result.processed, 1);
    assert.equal(result.report.counts.byCode.FRONTMATTER_INVALID, 1);
    assert.equal(readFileSync(target, 'utf8'), '---\nid: L-0002\n---\n已存在正文');
    const check = verify({ root });
    assert.equal(check.ok, false);
    assert.ok(check.errors.some((error) => error.includes('MISSING_FIELDS')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verify detects body drift and duplicate ids', () => {
  const { root } = sandbox({ withManifest: false });
  try {
    migrate({ root, currentYear: 2026 });
    const firstPath = join(root, LEGACY_DIR, NAME_A);
    const first = readFileSync(firstPath, 'utf8');
    writeFileSync(firstPath, `${first}篡改`, 'utf8');
    const secondPath = join(root, LEGACY_DIR, NAME_B);
    const parsed = parseFrontmatter(readFileSync(secondPath, 'utf8'));
    writeFileSync(secondPath, readFileSync(secondPath, 'utf8')
      .replace(`id: ${parsed.frontmatter.id}`, 'id: L-0001'), 'utf8');

    const result = verify({ root });
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((error) => error.includes('Duplicate id L-0001')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('migrate rejects empty corpus and assigns sequential ids without manifest', () => {
  const empty = mkdtempSync(join(tmpdir(), 'sswm-frontmatter-empty-'));
  try {
    assert.throws(() => migrate({ root: empty }), { code: 'NO_SOURCE_FILES' });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
  const { root } = sandbox({ withManifest: false });
  try {
    const result = migrate({ root, currentYear: 2026 });
    assert.deepEqual(result.entries.map((e) => e.frontmatter.id), ['L-0001', 'L-0002']);
    assert.equal(summarize(buildManifest([
      { filename: NAME_A, content: BODY_A },
      { filename: NAME_B, content: BODY_B },
    ])).count, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
