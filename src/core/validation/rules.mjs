/**
 * Load and normalize boundary-validation rules from config/validation-rules.json
 * or an in-process configuration object.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { PipelineError, assertObject, assertStringArray } from '../types.mjs';
import { assertSeverity } from '../errors/index.mjs';

export const DEFAULT_VALIDATION_RULES_PATH = 'config/validation-rules.json';

export const DEFAULT_VALIDATION_RULES = Object.freeze({
  version: 1,
  limits: {
    maxFileBytes: 262144,
    minContentChars: 1,
    maxLineLength: 20000,
    minYear: 1900,
    maxYear: 2100,
    maxTitleLength: 300,
    maxSourceLength: 120,
    maxSlugLength: 96,
    maxIdLength: 64,
    maxRelativeLinkDepth: 8,
  },
  encoding: {
    requireUtf8: true,
    rejectBOM: false,
    forbidControlChars: ['\0'],
  },
  frontmatter: {
    enabled: true,
    delimiter: '---',
    requiredFields: [
      'id', 'title', 'legacy_title', 'source', 'published_year',
      'slug', 'status', 'risk_level', 'legacy_path',
    ],
    idPattern: '^(?:L|C)-[0-9]{4,}$',
    slugPattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
    statusEnum: ['draft', 'review', 'published', 'archived'],
    riskLevelEnum: ['low', 'medium', 'high'],
  },
  links: {
    enabled: true,
    relativeLinkPattern: '\\]\\(([^)]+)\\)',
    allowedSchemes: ['http', 'https', 'mailto'],
    resolvedPathMustExist: true,
    followSymlinks: false,
  },
  rules: {
    EMPTY_FILE: 'error',
    INVALID_UTF8: 'error',
    DUPLICATE_ID: 'error',
    DUPLICATE_SLUG: 'error',
    MALFORMED_FRONTMATTER: 'error',
    INVALID_YEAR: 'error',
    BROKEN_RELATIVE_LINK: 'error',
    FILE_TOO_LARGE: 'error',
    UNKNOWN_FRONTMATTER_FIELD: 'warning',
    YEAR_FUTURE: 'warning',
    YEAR_INFERRED_FROM_BODY: 'warning',
    YEAR_MISSING: 'error',
    YEAR_BODY_MISMATCH: 'warning',
    RISK_SIGNAL: 'info',
  },
  strict: {
    failOnError: true,
    failOnWarning: false,
    reportWarnings: true,
  },
});

export function resolveValidationRules(config = {}) {
  assertObject(config, 'Validation rules', 'INVALID_VALIDATION_RULES');
  if (config.version !== undefined && config.version !== 1) {
    throw new PipelineError(`Unsupported validation rules version: ${config.version}`, 'UNSUPPORTED_CONFIG_VERSION');
  }
  const limits = { ...DEFAULT_VALIDATION_RULES.limits, ...(config.limits ?? {}) };
  for (const key of ['maxFileBytes', 'minContentChars', 'maxLineLength', 'minYear', 'maxYear', 'maxTitleLength', 'maxSourceLength', 'maxSlugLength', 'maxIdLength', 'maxRelativeLinkDepth']) {
    if (!Number.isInteger(limits[key]) || limits[key] < 0) {
      throw new PipelineError(`validation.limits.${key} must be a non-negative integer`, 'INVALID_VALIDATION_RULES');
    }
  }
  if (limits.minYear > limits.maxYear) {
    throw new PipelineError('validation.limits.minYear must not exceed maxYear', 'INVALID_VALIDATION_RULES');
  }
  const frontmatter = { ...DEFAULT_VALIDATION_RULES.frontmatter, ...(config.frontmatter ?? {}) };
  assertStringArray(frontmatter.requiredFields, 'frontmatter.requiredFields', 'INVALID_VALIDATION_RULES');
  assertStringArray(frontmatter.statusEnum, 'frontmatter.statusEnum', 'INVALID_VALIDATION_RULES');
  assertStringArray(frontmatter.riskLevelEnum, 'frontmatter.riskLevelEnum', 'INVALID_VALIDATION_RULES');
  const links = { ...DEFAULT_VALIDATION_RULES.links, ...(config.links ?? {}) };
  assertStringArray(links.allowedSchemes, 'links.allowedSchemes', 'INVALID_VALIDATION_RULES');
  const rules = { ...DEFAULT_VALIDATION_RULES.rules, ...(config.rules ?? {}) };
  for (const [code, severity] of Object.entries(rules)) {
    assertSeverity(severity);
  }
  const strict = { ...DEFAULT_VALIDATION_RULES.strict, ...(config.strict ?? {}) };
  return {
    version: 1,
    limits,
    encoding: { ...DEFAULT_VALIDATION_RULES.encoding, ...(config.encoding ?? {}) },
    frontmatter,
    links,
    rules,
    strict,
  };
}

export function loadValidationRules(configPath = DEFAULT_VALIDATION_RULES_PATH, { root = process.cwd(), readFile = readFileSync } = {}) {
  const target = isAbsolute(configPath) ? configPath : resolve(root, configPath);
  let raw;
  try {
    raw = JSON.parse(readFile(target, 'utf8'));
  } catch (error) {
    throw new PipelineError(
      `Cannot read validation rules at ${target}: ${error.message}`,
      'VALIDATION_RULES_READ_ERROR',
      { filePath: target },
    );
  }
  return resolveValidationRules(raw);
}

/** Resolve the effective severity for a diagnostic code, defaulting to 'error'. */
export function severityFor(rules, code) {
  return rules?.rules?.[code] ?? 'error';
}
