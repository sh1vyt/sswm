/**
 * Policy rule loading and validation for high-risk content governance.
 *
 * Rule config is immutable by convention: every regex is compiled once with
 * validated flags so that malformed configuration fails fast with a stable
 * `INVALID_POLICY_CONFIG` code instead of throwing at match time.
 */
import { readFileSync } from 'node:fs';
import { PipelineError, assertObject, assertStringArray } from '../types.mjs';

export const DEFAULT_POLICY_CONFIG_PATH = 'config/policy-keywords.json';
export const POLICY_CATEGORIES = Object.freeze([
  'gambling_promotion',
  'guaranteed_return',
  'contact_diversion',
  'app_download',
  'link_reference',
]);
export const VALID_SEVERITIES = Object.freeze(['high', 'medium', 'low']);
export const VALID_RULE_TYPES = Object.freeze(['keyword', 'regex']);
const ALLOWED_REGEX_FLAGS = new Set(['i', 'm', 's', 'u', 'g']);

export const DEFAULT_POLICY_CONFIG = Object.freeze({
  version: 1,
  enforcement: {
    rewriteContent: false,
    autoPublish: false,
    reviewAction: 'manual_review',
    quarantineAction: 'quarantine',
  },
  limits: {
    maxMatchesPerRule: 5,
    maxFindingsPerDocument: 60,
    maxKeywordLength: 120,
  },
  thresholds: {
    coreCategories: [...POLICY_CATEGORIES.slice(0, 4)],
    quarantineMinCategories: 2,
    quarantineRuleIds: ['OBFUSCATED_DOMAIN', 'MATH_DOMAIN'],
  },
  categories: {},
  rules: [],
});
