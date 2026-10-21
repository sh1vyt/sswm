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

