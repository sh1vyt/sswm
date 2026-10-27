import { resolve } from 'node:path';
import { PipelineError } from '../core/types.mjs';
import { runPipeline } from '../core/pipeline.mjs';

export const DEFAULT_CONFIG_PATH = 'config/pipeline.json';

export function parseArgs(argv) {
  const args = [...argv];
  const options = {
    input: null,
    output: null,
    strict: false,
    config: null,
    root: process.cwd(),
    help: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--strict') {
      options.strict = true;
      continue;
    }
    const match = token.match(/^--(input|output|config|root)(?:=(.*))?$/);
    if (!match) {
      throw new PipelineError(`Unknown argument: ${token}`, 'INVALID_ARGUMENT');
    }
    const [, key, inlineValue] = match;
    const value = inlineValue ?? args[++index];
    if (value === undefined || value.startsWith('--')) {
      throw new PipelineError(`Missing value for --${key}`, 'MISSING_ARGUMENT_VALUE');
    }
    options[key] = value;
  }
  return options;
}
