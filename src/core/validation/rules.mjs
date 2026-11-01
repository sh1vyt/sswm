/**
 * Load and normalize boundary-validation rules from config/validation-rules.json
 * or an in-process configuration object.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { PipelineError, assertObject, assertStringArray } from '../types.mjs';
import { assertSeverity } from '../errors/index.mjs';

export const DEFAULT_VALIDATION_RULES_PATH = 'config/validation-rules.json';

