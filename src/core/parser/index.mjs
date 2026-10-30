import { createHash } from 'node:crypto';
import { PipelineError, assertObject, assertSafeBasename, compareStrings } from '../types.mjs';

export const DEFAULT_PARSER_OPTIONS = {
  headingPattern: '<h1[^>]*>([^<]+)<\\/h1>',
  fallbackHeadingPattern: '^#\\s+(.+)$',
  timestampPattern: '更新时间：(\\d{4})年(\\d{2})月(\\d{2})日(\\d{2})时(\\d{2})分(\\d{2})秒',
  linkPattern: 'https?:\\/\\/|www\\.',
};

export function resolveParserOptions(options = {}) {
  assertObject(options, 'Parser options');
  return {
    headingPattern: options.headingPattern ?? DEFAULT_PARSER_OPTIONS.headingPattern,
    fallbackHeadingPattern: options.fallbackHeadingPattern ?? DEFAULT_PARSER_OPTIONS.fallbackHeadingPattern,
    timestampPattern: options.timestampPattern ?? DEFAULT_PARSER_OPTIONS.timestampPattern,
    linkPattern: options.linkPattern ?? DEFAULT_PARSER_OPTIONS.linkPattern,
  };
}

/**
 * Parse the legacy `<title>--<source>.md` filename contract.
 * Leading 19xx/20xx year prefixes are separated from the title.
 */
