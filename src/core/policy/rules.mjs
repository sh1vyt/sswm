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

function assertPositiveInteger(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new PipelineError(`${name} must be a positive integer`, 'INVALID_POLICY_CONFIG');
  }
  return value;
}

function assertNonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new PipelineError(`${name} must be a non-negative integer`, 'INVALID_POLICY_CONFIG');
  }
  return value;
}

function compileRegex(rule, maxKeywordLength) {
  const flags = rule.flags ?? 'i';
  if (typeof flags !== 'string' || flags.length > ALLOWED_REGEX_FLAGS.size
    || new Set(flags).size !== flags.length
    || [...flags].some((flag) => !ALLOWED_REGEX_FLAGS.has(flag))) {
    throw new PipelineError(`Invalid regex flags for rule ${rule.id}: ${flags}`, 'INVALID_POLICY_CONFIG');
  }
  if (typeof rule.pattern !== 'string' || rule.pattern.trim() === '' || rule.pattern.length > maxKeywordLength) {
    throw new PipelineError(`Invalid regex pattern for rule ${rule.id}`, 'INVALID_POLICY_CONFIG');
  }
  if (flags.includes('g')) {
    throw new PipelineError(`Regex flags must not include 'g' for rule ${rule.id}`, 'INVALID_POLICY_CONFIG');
  }
  try {
    // `g` is appended internally to collect all distinct matches within a document.
    return new RegExp(rule.pattern, `${flags}g`);
  } catch (error) {
    throw new PipelineError(`Cannot compile regex for rule ${rule.id}: ${error.message}`, 'INVALID_POLICY_CONFIG');
  }
}

/**
 * Validate raw policy config and return a normalized, ready-to-evaluate object.
 * Each rule carries `compiled` (RegExp) for regex rules or `keywords` for keyword rules.
 */
export function resolvePolicyConfig(config) {
  assertObject(config, 'Policy config', 'INVALID_POLICY_CONFIG');
  if (config.version !== 1) {
    throw new PipelineError(`Unsupported policy config version: ${config.version}`, 'INVALID_POLICY_CONFIG');
  }
  const enforcement = config.enforcement ?? DEFAULT_POLICY_CONFIG.enforcement;
  const limits = config.limits ?? DEFAULT_POLICY_CONFIG.limits;
  const thresholds = config.thresholds ?? DEFAULT_POLICY_CONFIG.thresholds;
  assertObject(enforcement, 'policy.enforcement', 'INVALID_POLICY_CONFIG');
  assertObject(limits, 'policy.limits', 'INVALID_POLICY_CONFIG');
  assertObject(thresholds, 'policy.thresholds', 'INVALID_POLICY_CONFIG');
  if (enforcement.rewriteContent !== false || enforcement.autoPublish !== false) {
    throw new PipelineError('Policy enforcement must never rewrite content or auto-publish', 'INVALID_POLICY_CONFIG');
  }
  if (enforcement.reviewAction !== 'manual_review' || enforcement.quarantineAction !== 'quarantine') {
    throw new PipelineError('Policy enforcement actions must be manual_review/quarantine', 'INVALID_POLICY_CONFIG');
  }

  const maxMatchesPerRule = assertPositiveInteger(limits.maxMatchesPerRule ?? 5, 'limits.maxMatchesPerRule');
  const maxFindingsPerDocument = assertPositiveInteger(limits.maxFindingsPerDocument ?? 60, 'limits.maxFindingsPerDocument');
  const maxKeywordLength = assertPositiveInteger(limits.maxKeywordLength ?? 120, 'limits.maxKeywordLength');

  assertStringArray(thresholds.coreCategories ?? [], 'thresholds.coreCategories', 'INVALID_POLICY_CONFIG');
  for (const category of thresholds.coreCategories ?? []) {
    if (!(category in (config.categories ?? {}))) {
      throw new PipelineError(`Unknown core category: ${category}`, 'INVALID_POLICY_CONFIG');
    }
  }
  const quarantineMinCategories = assertNonNegativeInteger(
    thresholds.quarantineMinCategories ?? 2,
    'thresholds.quarantineMinCategories',
  );
  assertStringArray(thresholds.quarantineRuleIds ?? [], 'thresholds.quarantineRuleIds', 'INVALID_POLICY_CONFIG');

  const categories = assertObject(config.categories, 'policy.categories', 'INVALID_POLICY_CONFIG');
  for (const [name, def] of Object.entries(categories)) {
    assertObject(def, `categories.${name}`, 'INVALID_POLICY_CONFIG');
    if (typeof def.label !== 'string' || def.label.trim() === '') {
      throw new PipelineError(`Missing label for category ${name}`, 'INVALID_POLICY_CONFIG');
    }
    if (!VALID_SEVERITIES.includes(def.severity)) {
      throw new PipelineError(`Invalid severity for category ${name}`, 'INVALID_POLICY_CONFIG');
    }
    assertStringArray(def.keywords ?? [], `categories.${name}.keywords`, 'INVALID_POLICY_CONFIG');
    if ((def.keywords ?? []).some((keyword) => keyword.length > maxKeywordLength)) {
      throw new PipelineError(`Keyword too long in category ${name}`, 'INVALID_POLICY_CONFIG');
    }
  }

  if (!Array.isArray(config.rules) || config.rules.length === 0) {
    throw new PipelineError('policy.rules must be a non-empty array', 'INVALID_POLICY_CONFIG');
  }
  const seenRuleIds = new Set();
  const rules = config.rules.map((rawRule) => {
    assertObject(rawRule, 'policy rule', 'INVALID_POLICY_CONFIG');
    if (typeof rawRule.id !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(rawRule.id)) {
      throw new PipelineError(`Invalid rule id: ${rawRule.id}`, 'INVALID_POLICY_CONFIG');
    }
    if (seenRuleIds.has(rawRule.id)) {
      throw new PipelineError(`Duplicate rule id: ${rawRule.id}`, 'INVALID_POLICY_CONFIG');
    }
    seenRuleIds.add(rawRule.id);
    if (!VALID_RULE_TYPES.includes(rawRule.type)) {
      throw new PipelineError(`Invalid rule type for ${rawRule.id}: ${rawRule.type}`, 'INVALID_POLICY_CONFIG');
    }
    if (typeof rawRule.category !== 'string' || !(rawRule.category in categories)) {
      throw new PipelineError(`Unknown category for rule ${rawRule.id}: ${rawRule.category}`, 'INVALID_POLICY_CONFIG');
    }
    if (!VALID_SEVERITIES.includes(rawRule.severity)) {
      throw new PipelineError(`Invalid severity for rule ${rawRule.id}`, 'INVALID_POLICY_CONFIG');
    }
    const ignoreHosts = assertStringArray(rawRule.ignoreHosts ?? [], `rules.${rawRule.id}.ignoreHosts`, 'INVALID_POLICY_CONFIG')
      .map((host) => host.toLowerCase());

    const normalized = { ...rawRule, ignoreHosts };
    if (rawRule.type === 'keyword') {
      const keywords = categories[rawRule.category].keywords;
      if (!Array.isArray(keywords) || keywords.length === 0) {
        throw new PipelineError(`Keyword rule ${rawRule.id} has no keywords in category ${rawRule.category}`, 'INVALID_POLICY_CONFIG');
      }
      normalized.keywords = keywords;
      normalized.compiled = null;
    } else {
      normalized.compiled = compileRegex(rawRule, maxKeywordLength);
      normalized.keywords = [];
    }
    return normalized;
  });

  return {
    version: config.version,
    enforcement: { ...enforcement },
    limits: { maxMatchesPerRule, maxFindingsPerDocument, maxKeywordLength },
    thresholds: {
      coreCategories: [...(thresholds.coreCategories ?? [])],
      quarantineMinCategories,
      quarantineRuleIds: [...(thresholds.quarantineRuleIds ?? [])],
    },
    categories,
    rules,
  };
}

export function loadPolicyConfig(configPath) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new PipelineError(`Cannot read policy config at ${configPath}: ${error.message}`, 'POLICY_CONFIG_READ_ERROR');
  }
  return resolvePolicyConfig(raw);
}
