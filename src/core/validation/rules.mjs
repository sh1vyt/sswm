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
