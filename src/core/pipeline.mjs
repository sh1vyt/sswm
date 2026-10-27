import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { writeCatalog, buildCatalog } from './catalog/index.mjs';
import { parseMarkdown, parseSourceBatch, resolveParserOptions } from './parser/index.mjs';
import { normalizeBatch, resolveNormalizerOptions } from './normalizer/index.mjs';
import { loadPipelineConfig, scanSources } from './scanner/index.mjs';
import { PipelineError, assertObject } from './types.mjs';

export function resolvePipelineOptions({
  input = '.',
  output = 'catalog/catalog.json',
  strict = false,
  config = null,
  configPath = null,
  root = process.cwd(),
  generatedAt = null,
  readFile = readFileSync,
} = {}) {
  const rootPath = resolve(root);
  const resolvedConfigPath = configPath
    ? (isAbsolute(configPath) ? configPath : resolve(rootPath, configPath))
    : null;
  const loaded = config ?? (resolvedConfigPath ? loadPipelineConfig(resolvedConfigPath) : null);
  const scanner = loaded?.scanner ?? {};
  const parser = resolveParserOptions(loaded?.parser ?? {});
  const normalizer = resolveNormalizerOptions(loaded?.normalizer ?? {});
  const catalog = loaded?.catalog ?? {};
  if (typeof strict !== 'boolean') {
    throw new PipelineError('strict must be a boolean', 'INVALID_OPTIONS');
  }
  return {
    input,
    output: isAbsolute(output) ? output : resolve(rootPath, output),
    strict,
    root: rootPath,
    generatedAt,
    scanner: {
      extensions: scanner.extensions ?? ['.md'],
      ignore: scanner.ignore ?? [],
      requireLegacySeparator: scanner.requireLegacySeparator ?? true,
      recursive: scanner.recursive ?? false,
    },
    parser,
    normalizer,
    catalog: {
      schemaVersion: catalog.schemaVersion ?? 1,
      indent: catalog.indent ?? 2,
      trailingNewline: catalog.trailingNewline ?? true,
    },
    readFile,
  };
}

/**
 * Execute the full scan -> parse -> normalize -> catalog pipeline.
 * Deterministic by default: no timestamps in output unless explicitly provided,
 * all records sorted by legacyPath, IDs assigned by sorted order.
 */
export function runPipeline(overrides = {}) {
  assertObject(overrides, 'Pipeline options');
  const opts = resolvePipelineOptions(overrides);
  const scanned = scanSources({
    input: opts.input,
    root: opts.root,
    ...opts.scanner,
  });
  if (scanned.length === 0) {
    throw new PipelineError(`No legacy Markdown sources found in ${opts.input}`, 'NO_SOURCE_FILES');
  }

  const rawRecords = scanned.map((source) => {
    const content = opts.readFile(source.absolutePath, 'utf8');
    return { ...source, content };
  });
  const { documents, errors: parseErrors } = parseSourceBatch(rawRecords, {
    options: opts.parser,
    strict: opts.strict,
  });
  if (opts.strict && parseErrors.length > 0) {
    throw new PipelineError(`${parseErrors.length} document(s) failed strict parsing`, 'STRICT_PARSE_ERROR', parseErrors);
  }

  const contentByPath = new Map(rawRecords.map((record) => [record.relativePath, record.content]));
  const entries = normalizeBatch(documents, {
    options: opts.normalizer,
    contentByPath,
  });
  const catalog = buildCatalog(entries, {
    options: opts.catalog,
    generatedAt: opts.generatedAt,
  });
  const outputPath = writeCatalog(catalog, opts.output, opts.catalog);
  return { catalog, outputPath, scanned: scanned.length, errors: parseErrors };
}
