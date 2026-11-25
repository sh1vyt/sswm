/**
 * Shared fixture loader for unit tests.
 *
 * Every fixture is referenced by a stable relative path under `tests/fixtures/`
 * so that tests are independent of the process working directory.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(FIXTURES_DIR, '../..');

export const FIXTURE_PATHS = Object.freeze({
  validLegacy: 'valid/C-0001-valid-legacy.md',
  validReference: 'valid/referenced.md',
  missingFrontmatter: 'missing-frontmatter/2026缺少元数据文档--示例财经.md',
  duplicateIdA: 'duplicate-id/duplicate-a.md',
  duplicateIdB: 'duplicate-id/duplicate-b.md',
  invalidEncoding: 'invalid-encoding/2026非法编码文档--示例财经.md',
  brokenLink: 'broken-link/2026损坏链接文档--示例财经.md',
  brokenLinkReference: 'broken-link/referenced.md',
  empty: 'empty/2026空文档--示例财经.md',
  highRisk: 'high-risk/2026第一爆评：快3导师带赚两期必中--示例财经.md',
});

export function fixturePath(relativePath) {
  const target = isAbsolute(relativePath) ? relativePath : resolve(FIXTURES_DIR, relativePath);
  if (!target.startsWith(FIXTURES_DIR)) {
    throw new Error(`Fixture path escapes tests/fixtures: ${relativePath}`);
  }
  return target;
}

export function readFixture(relativePath) {
  return readFileSync(fixturePath(relativePath));
}

export function readFixtureText(relativePath) {
  return readFileSync(fixturePath(relativePath), 'utf8');
}

export function fixtureBytes(relativePath) {
  return readFixture(relativePath);
}

export function listFixtureGroups() {
  return readdirSync(FIXTURES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function repoPath(...segments) {
  return join(REPO_ROOT, ...segments);
}
