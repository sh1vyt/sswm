import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { writeCatalog, buildCatalog } from './catalog/index.mjs';
import { parseMarkdown, parseSourceBatch, resolveParserOptions } from './parser/index.mjs';
import { normalizeBatch, resolveNormalizerOptions } from './normalizer/index.mjs';
import { loadPipelineConfig, scanSources } from './scanner/index.mjs';
import { PipelineError, assertObject } from './types.mjs';

